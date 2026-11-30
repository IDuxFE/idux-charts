import type { TooltipComponentOption } from 'echarts/components'
import { version } from 'echarts/core'
import type { EChartsType } from 'echarts/core'
import type { ChartProps } from '../types'

// ECharts 5.4 only supports body mounting; bridge its cached body coordinate system.
const [major, minor] = version.split('.').map(Number)
const legacyBodyMount = major === 5 && minor! < 5

/** Own default HTML tooltips outside clipping cards, without overriding native opt-outs. */
export function createTooltipLayout(
  getContainer: () => HTMLElement | undefined,
  getChart: () => EChartsType | undefined,
) {
  let portal: HTMLDivElement | undefined
  let ownerDocument: Document | undefined
  let bodyOrigin: HTMLDivElement | undefined

  const hide = () => getChart()?.dispatchAction({ type: 'hideTip' })
  const onScroll = (event: Event) => {
    if (portal?.contains(event.target as Node)) return
    hide()
    // Native hover events can reopen ECharts during scrolling. Keep stale content
    // out of the paint tree until its position has actually been recomputed.
    if (portal) portal.style.display = 'none'
  }
  const movePortal = () => {
    if (!portal || !ownerDocument) return
    const fullscreen = ownerDocument.fullscreenElement
    const parent = fullscreen?.contains(getContainer() ?? null) ? fullscreen : ownerDocument.body
    parent.appendChild(portal)
  }
  const onFullscreen = () => {
    movePortal()
    hide()
  }
  const syncLegacyCoordinates = () => {
    if (!portal || !bodyOrigin || !ownerDocument) return
    // Probe the same absolute containing block used by ECharts appendToBody.
    // Fullscreen changes the portal parent, while ECharts continues using body coordinates.
    portal.style.transform = ''
    const origin = bodyOrigin.getBoundingClientRect()
    const bounds = portal.getBoundingClientRect()
    const portalScaleX = bounds.width / (portal.offsetWidth || 1) || 1
    const portalScaleY = bounds.height / (portal.offsetHeight || 1) || 1
    const scaleX = (origin.width / 100 || 1) / portalScaleX
    const scaleY = (origin.height / 100 || 1) / portalScaleY
    portal.style.transform = `matrix(${scaleX},0,0,${scaleY},${(origin.left - bounds.left) / portalScaleX},${(origin.top - bounds.top) / portalScaleY})`
  }
  const appendTo = (container: HTMLElement) => {
    if (!portal) {
      ownerDocument = container.ownerDocument
      portal = ownerDocument.createElement('div')
      portal.className = 'ix-chart-tooltip-portal'
      // ECharts rewrites inline styles before its throttled position callback.
      // Persist hit testing independently so ordinary tips never intercept clicks.
      const hitTesting = ownerDocument.createElement('style')
      hitTesting.textContent =
        '.ix-chart-tooltip-portal > .ix-chart-tooltip { pointer-events: none !important; } .ix-chart-tooltip-portal > .ix-chart-tooltip[data-ix-chart-enterable="true"] { pointer-events: auto !important; }'
      portal.appendChild(hitTesting)
      // A stable viewport-sized coordinate system also survives grid transforms.
      portal.style.cssText = `position:${legacyBodyMount ? 'absolute' : 'fixed'};left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:9999999;transform-origin:0 0;`
      if (legacyBodyMount) {
        bodyOrigin = ownerDocument.createElement('div')
        bodyOrigin.style.cssText =
          'position:absolute;left:0;top:0;width:100px;height:100px;pointer-events:none;visibility:hidden;'
        ownerDocument.body.appendChild(bodyOrigin)
      }
      ownerDocument.addEventListener('scroll', onScroll, true)
      ownerDocument.addEventListener('fullscreenchange', onFullscreen)
      ownerDocument.defaultView?.addEventListener('resize', hide)
      movePortal()
    }
    return portal
  }
  const position =
    (enterable?: boolean): Extract<TooltipComponentOption['position'], Function> =>
    (point, _params, dom, _rect, size) => {
      const container = getContainer()
      if (!container || !dom || !('style' in dom)) return point
      const element = dom as HTMLElement
      if (legacyBodyMount) {
        const host = appendTo(container)
        if (element.parentElement !== host) host.appendChild(element)
      }
      if (portal) portal.style.display = ''
      syncLegacyCoordinates()
      const doc = container.ownerDocument
      const viewport = doc.defaultView?.visualViewport
      const left = (viewport?.offsetLeft ?? 0) + 8
      const top = (viewport?.offsetTop ?? 0) + 8
      const width = viewport?.width ?? doc.documentElement.clientWidth
      const height = viewport?.height ?? doc.documentElement.clientHeight
      element.style.boxSizing = 'border-box'
      element.style.maxWidth = `${Math.max(1, width - 16)}px`
      element.style.maxHeight = `${Math.max(1, height - 16)}px`
      element.style.overflow = 'auto'
      const bounds = container.getBoundingClientRect()
      const scaleX = bounds.width / size.viewSize[0] || 1
      const scaleY = bounds.height / size.viewSize[1] || 1
      // Re-measure after applying size limits; ECharts supplied the unconstrained size.
      const tooltipWidth = element.offsetWidth
      const tooltipHeight = element.offsetHeight
      const scrollable = [element, ...element.querySelectorAll('.charts-tooltips-columns')].some(
        node => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight,
      )
      element.dataset.ixChartEnterable = String(
        enterable === true || (enterable !== false && scrollable),
      )
      const x = bounds.left + point[0] * scaleX
      const y = bounds.top + point[1] * scaleY
      const right = left + width - 16
      const bottom = top + height - 16
      const fit = (anchor: number, length: number, min: number, max: number) =>
        Math.max(
          min,
          Math.min(anchor + 20 + length <= max ? anchor + 20 : anchor - length - 20, max - length),
        )
      return [
        (fit(x, tooltipWidth, left, right) - bounds.left) / scaleX,
        (fit(y, tooltipHeight, top, bottom) - bounds.top) / scaleY,
      ]
    }

  const prepareTooltip = (tooltip: TooltipComponentOption): TooltipComponentOption => {
    // These options express caller-owned placement, including legacy appendToBody.
    if (
      tooltip.renderMode === 'richText' ||
      tooltip.position != null ||
      tooltip.appendTo != null ||
      tooltip.appendToBody != null ||
      tooltip.confine != null ||
      tooltip.align != null ||
      tooltip.verticalAlign != null
    )
      return tooltip
    return {
      ...tooltip,
      ...(legacyBodyMount ? { appendToBody: true } : { appendTo }),
      position: position(tooltip.enterable),
      confine: false,
      enterable: tooltip.enterable ?? true,
    }
  }

  return {
    prepare(options: ChartProps): ChartProps {
      if (!options.tooltip) return options
      return {
        ...options,
        tooltip: Array.isArray(options.tooltip)
          ? options.tooltip.map(prepareTooltip)
          : prepareTooltip(options.tooltip),
      }
    },
    dispose() {
      ownerDocument?.removeEventListener('scroll', onScroll, true)
      ownerDocument?.removeEventListener('fullscreenchange', onFullscreen)
      ownerDocument?.defaultView?.removeEventListener('resize', hide)
      portal?.remove()
      bodyOrigin?.remove()
      bodyOrigin = undefined
      portal = undefined
      ownerDocument = undefined
    },
  }
}

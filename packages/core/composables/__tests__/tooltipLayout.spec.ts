import { describe, expect, it, vi } from 'vitest'
import type { TooltipComponentOption } from 'echarts/components'
import { createTooltipLayout } from '../tooltipLayout'

describe('default tooltip placement ownership', () => {
  it('preserves native placement opt-outs and richText without mutating caller options', () => {
    const layout = createTooltipLayout(
      () => undefined,
      () => undefined,
    )
    const overrides: TooltipComponentOption[] = [
      { position: [10, 20] },
      { appendTo: 'body' },
      { appendToBody: false },
      { confine: false },
      { confine: true },
      { renderMode: 'richText' },
      { align: 'right' },
    ]
    for (const tooltip of overrides) expect(layout.prepare({ tooltip }).tooltip).toBe(tooltip)
    const tooltip = { trigger: 'axis' as const, enterable: false }
    expect(layout.prepare({ tooltip }).tooltip).toMatchObject({
      enterable: false,
      confine: false,
      appendTo: expect.any(Function),
      position: expect.any(Function),
    })
    expect(tooltip).not.toHaveProperty('appendTo')
    expect(layout.prepare({}).tooltip).toBeUndefined()
    expect(layout.prepare({ tooltip: [{}, overrides[0]!] }).tooltip).toHaveLength(2)
  })

  it('owns one portal and removes global listeners when disposed or rebuilt', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const dispatchAction = vi.fn()
    const layout = createTooltipLayout(
      () => container,
      () => ({ dispatchAction }) as any,
    )
    try {
      const option = layout.prepare({ tooltip: {} }).tooltip as TooltipComponentOption
      const appendTo = option.appendTo as (el: HTMLElement) => HTMLElement
      const portal = appendTo(container)
      expect(appendTo(container)).toBe(portal)
      expect(portal.parentElement).toBe(document.body)
      dispatchAction.mockClear()
      portal.dispatchEvent(new Event('scroll'))
      expect(dispatchAction).not.toHaveBeenCalled()
      container.dispatchEvent(new Event('scroll'))
      expect(dispatchAction).toHaveBeenCalledWith({ type: 'hideTip' })
      expect(portal.style.display).toBe('none')
      layout.dispose()
      expect(portal.isConnected).toBe(false)
      dispatchAction.mockClear()
      container.dispatchEvent(new Event('scroll'))
      expect(dispatchAction).not.toHaveBeenCalled()
      expect(appendTo(container)).not.toBe(portal)
    } finally {
      layout.dispose()
      container.remove()
    }
  })
  it('tolerates a late positioning callback after the chart host is gone', () => {
    const layout = createTooltipLayout(
      () => undefined,
      () => undefined,
    )
    const option = layout.prepare({ tooltip: {} }).tooltip as TooltipComponentOption
    const position = option.position as Function
    expect(
      position([12, 24], [], null, null, { viewSize: [100, 100], contentSize: [20, 30] }),
    ).toEqual([12, 24])
    layout.dispose()
  })

  it('bridges ECharts 5.4 body coordinates through fullscreen transitions', async () => {
    vi.resetModules()
    vi.doMock('echarts/core', () => ({ version: '5.4.3' }))
    try {
      const { createTooltipLayout: createLegacyLayout } = await import('../tooltipLayout')
      const container = document.createElement('div')
      const card = document.createElement('section')
      card.appendChild(container)
      document.body.appendChild(card)
      const layout = createLegacyLayout(
        () => container,
        () => undefined,
      )
      try {
        const option = layout.prepare({ tooltip: {} }).tooltip as TooltipComponentOption
        expect(option.appendToBody).toBe(true)
        const dom = document.createElement('div')
        document.body.appendChild(dom)
        const position = option.position as Function
        position([12, 24], [], dom, null, { viewSize: [100, 100], contentSize: [20, 30] })
        const portal = dom.parentElement!
        expect(portal.className).toBe('ix-chart-tooltip-portal')
        expect(portal.style.position).toBe('absolute')
        expect(portal.style.transform).toContain('matrix(')
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: card })
        document.dispatchEvent(new Event('fullscreenchange'))
        position([12, 24], [], dom, null, { viewSize: [100, 100], contentSize: [20, 30] })
        expect(portal.parentElement).toBe(card)
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
        document.dispatchEvent(new Event('fullscreenchange'))
        expect(portal.parentElement).toBe(document.body)
      } finally {
        layout.dispose()
        card.remove()
        delete (document as any).fullscreenElement
      }
    } finally {
      vi.doUnmock('echarts/core')
      vi.resetModules()
    }
  })
})

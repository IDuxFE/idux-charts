import { test, expect } from '../fixture.js'

test('Vue 2 default tooltip escapes clipping, follows scrolling and fullscreen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 500 })
  await page.goto('/?tooltip-layout')
  await expect(page.locator('svg')).toBeVisible()
  const tooltip = page.locator('.ix-chart-tooltip')
  const show = async (parent = 'body') => {
    // Fullscreen can emit resize/scroll after fullscreenElement has changed.
    // Those events intentionally hide the tooltip. Reopen it until content and
    // placement and portal parent are ready together. The fullscreen promise
    // can resolve before its event handler has moved the portal.
    await expect
      .poll(async () => {
        await page.evaluate(() =>
          window.tooltipChart.dispatchAction({ type: 'showTip', x: 140, y: 60 }),
        )
        return tooltip.evaluateAll((elements, expectedParent) => {
          const el = elements[0]
          if (!el) return { visible: false, items: 0, inViewport: false, mounted: false }
          const r = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          return {
            visible:
              r.width > 0 &&
              r.height > 0 &&
              style.visibility !== 'hidden' &&
              style.display !== 'none',
            items: el.querySelectorAll('.charts-tooltips-item').length,
            mounted:
              expectedParent === 'fullscreen'
                ? document.fullscreenElement?.contains(el) === true
                : el.closest('.ix-chart-tooltip-portal')?.parentElement === document.body,
            inViewport:
              r.top >= 7 && r.left >= 7 && r.bottom <= innerHeight - 7 && r.right <= innerWidth - 7,
          }
        }, parent)
      })
      .toEqual({ visible: true, items: 4, inViewport: true, mounted: true })
  }
  await show()
  expect(await tooltip.evaluate(el => !el.closest('#tooltip-card'))).toBe(true)
  await page.evaluate(() => scrollTo(0, 30))
  await expect(tooltip).toBeHidden()
  await show()
  await page.getByRole('button', { name: 'Fullscreen' }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('tooltip-card')
  await show('fullscreen')
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await show()
})

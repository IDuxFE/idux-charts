import { test, expect } from '../fixture.js'

test('Vue 2 default tooltip escapes clipping, follows scrolling and fullscreen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 500 })
  await page.goto('/?tooltip-layout')
  await expect(page.locator('svg')).toBeVisible()
  const tooltip = page.locator('.ix-chart-tooltip')
  const show = async () => {
    await expect
      .poll(async () => {
        await page.evaluate(() =>
          window.tooltipChart.dispatchAction({ type: 'showTip', x: 140, y: 60 }),
        )
        return tooltip.isVisible()
      })
      .toBe(true)
    await expect(tooltip.locator('.charts-tooltips-item')).toHaveCount(4)
    expect(
      await tooltip.evaluate(el => {
        const r = el.getBoundingClientRect()
        return r.top >= 7 && r.left >= 7 && r.bottom <= innerHeight - 7 && r.right <= innerWidth - 7
      }),
    ).toBe(true)
  }
  await show()
  expect(await tooltip.evaluate(el => !el.closest('#tooltip-card'))).toBe(true)
  await page.evaluate(() => scrollTo(0, 30))
  await expect(tooltip).toBeHidden()
  await show()
  await page.getByRole('button', { name: 'Fullscreen' }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('tooltip-card')
  await show()
  expect(await tooltip.evaluate(el => document.fullscreenElement.contains(el))).toBe(true)
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await show()
  expect(
    await tooltip.evaluate(
      el => el.closest('.ix-chart-tooltip-portal').parentElement === document.body,
    ),
  ).toBe(true)
})

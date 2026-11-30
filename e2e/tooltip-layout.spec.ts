import { test, expect } from './browserTest'
import { fixtureBaseURL } from './environment'
import type { Page } from '@playwright/test'

const tooltip = (page: Page) => page.locator('.ix-chart-tooltip')
async function show(page: Page, x = 140, y = 45) {
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as any).tooltipChart().getWidth() ===
          document.querySelector('.ix-chart-canvas')?.clientWidth,
      ),
    )
    .toBe(true)
  const bounds = await page.locator('.ix-chart-canvas').boundingBox()
  await page.mouse.move(bounds!.x + x, bounds!.y + y)
  await expect
    .poll(async () => {
      await page.evaluate(({ x, y }) => (window as any).showTooltip(x, y), { x, y })
      return tooltip(page).isVisible()
    })
    .toBe(true)
  await expect(tooltip(page)).toBeVisible()
}
async function expectInsideViewport(page: Page) {
  await expect
    .poll(async () =>
      tooltip(page).evaluate(el => {
        const r = el.getBoundingClientRect()
        return r.left >= 7 && r.top >= 7 && r.right <= innerWidth - 7 && r.bottom <= innerHeight - 7
      }),
    )
    .toBe(true)
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 500 })
  await page.goto(`${fixtureBaseURL}?tooltip-layout`)
  await expect(page.locator('[_echarts_instance_] svg')).toBeVisible()
})

test('four-row tooltip escapes a small transformed clipping card and stays within viewport', async ({
  page,
}) => {
  await show(page)
  await expect(tooltip(page).locator('.charts-tooltips-item')).toHaveCount(4)
  await expectInsideViewport(page)
  expect(
    await tooltip(page).evaluate(
      el => !!el.closest('.ix-chart-tooltip-portal') && !el.closest('#tooltip-card'),
    ),
  ).toBe(true)
  // Check actual paint visibility, not just bounding boxes outside a clipping ancestor.
  expect(
    await tooltip(page).evaluate(el => {
      const r = el.getBoundingClientRect()
      const previous = (el as HTMLElement).style.pointerEvents
      ;(el as HTMLElement).style.setProperty('pointer-events', 'auto', 'important')
      try {
        return el.contains(document.elementFromPoint(r.left + 20, r.top + 20))
      } finally {
        ;(el as HTMLElement).style.pointerEvents = previous
      }
    }),
  ).toBe(true)
  await page.getByRole('button', { name: 'Theme', exact: true }).click()
  await show(page, 390, 70)
  await expectInsideViewport(page)
  await expect(tooltip(page)).toHaveAttribute('data-ix-chart-theme', 'dark')
})

test('page and nested scrolling hide stale tooltips and hover uses the new coordinates', async ({
  page,
}) => {
  await show(page)
  await page.evaluate(() => window.scrollTo(0, 50))
  await expect(tooltip(page)).toBeHidden()
  await show(page)
  await expectInsideViewport(page)
  await page.locator('#scroller').evaluate(el => {
    el.scrollTop = 50
  })
  await expect(tooltip(page)).toBeHidden()
  await show(page)
  await expectInsideViewport(page)
})

test('fullscreen entry and exit keep the tooltip in the visible layer, then unmount removes its portal', async ({
  page,
}) => {
  await show(page)
  await page.getByRole('button', { name: 'Fullscreen', exact: true }).click()
  await expect.poll(() => page.evaluate(() => document.fullscreenElement?.id)).toBe('tooltip-card')
  await show(page)
  expect(await tooltip(page).evaluate(el => document.fullscreenElement?.contains(el))).toBe(true)
  await expectInsideViewport(page)
  await page.evaluate(() => document.exitFullscreen())
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true)
  await show(page)
  expect(
    await tooltip(page).evaluate(
      el => el.closest('.ix-chart-tooltip-portal')?.parentElement === document.body,
    ),
  ).toBe(true)
  await expectInsideViewport(page)
  await page.getByRole('button', { name: 'Unmount', exact: true }).click()
  await expect(page.locator('.ix-chart-tooltip-portal')).toHaveCount(0)
})

test('oversized content scrolls within the viewport without disappearing', async ({ page }) => {
  await page.getByRole('button', { name: 'Many rows', exact: true }).click()
  await show(page)
  await expect(tooltip(page).locator('.charts-tooltips-item')).toHaveCount(40)
  await expectInsideViewport(page)
  expect(
    await tooltip(page).evaluate(el =>
      [el, ...el.querySelectorAll('*')].some(
        node => node.scrollHeight > node.clientHeight || node.scrollWidth > node.clientWidth,
      ),
    ),
  ).toBe(true)
  await tooltip(page).evaluate(el => {
    for (const node of [el, ...el.querySelectorAll('*')]) {
      node.scrollTop = node.scrollHeight
      node.scrollLeft = node.scrollWidth
    }
  })
  await expect(tooltip(page)).toBeVisible()
})

test('viewport edges and scaled grid cards use visible coordinates', async ({ page }) => {
  for (const [left, top] of [
    [-40, -10],
    [380, 370],
  ]) {
    await page.locator('#tooltip-card').evaluate(
      (el, { left, top }) => {
        Object.assign((el as HTMLElement).style, {
          position: 'fixed',
          left: `${left}px`,
          top: `${top}px`,
          transform: 'scale(0.8)',
          transformOrigin: 'top left',
        })
      },
      { left: left!, top: top! },
    )
    await page.evaluate(() => (window as any).showTooltip(140, 45))
    await expect(tooltip(page)).toBeVisible()
    await expectInsideViewport(page)
  }
})

test('single-row tooltips retain automatic placement', async ({ page }) => {
  await page.getByRole('button', { name: 'One row', exact: true }).click()
  await show(page)
  await expect(tooltip(page).locator('.charts-tooltips-item')).toHaveCount(1)
  await expectInsideViewport(page)
})

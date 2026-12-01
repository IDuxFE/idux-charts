// @vitest-environment node
/**
 * Guard seeded browser distribution and complete, non-overlapping receipt verification.
 * Entry: Vitest / check:ci; uses synthetic cases, not the changing live E2E catalogue.
 * Protect reproducibility, browser-independent case identities and bounded count skew.
 */
import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  partitions,
  caseId,
  collectCases,
  partitionCases,
  createPlan,
  createDurationEstimator,
  testList,
  verifyPlans,
} from '../e2e-partition.mjs'

const cases = Array.from({ length: 254 }, (_, index) => ({
  file: `chart-${index % 7}.spec.ts`,
  titlePath: ['交互行为', `scenario ${index}`],
}))

test('assigns the complete catalogue exactly once with balanced partition counts', () => {
  const assignments = partitionCases(cases, 'run-123')
  const selected = Object.values(assignments).flat()
  expect(selected.map(caseId).sort()).toEqual(cases.map(caseId).sort())
  expect(new Set(selected.map(caseId)).size).toBe(254)
  expect(partitions.map(({ id }) => assignments[id].length).sort()).toEqual([50, 51, 51, 51, 51])
})

test('reproduces a seed independently of collection order and changes assignments for new runs', () => {
  const original = partitionCases(cases, 'run-123')
  expect(partitionCases([...cases].reverse(), 'run-123')).toEqual(original)
  expect(partitionCases(cases, 'run-124')).not.toEqual(original)
})

test('keeps nested titles and file names without browser-dependent identities', () => {
  const report = {
    suites: [
      {
        title: 'chart.spec.ts',
        suites: [
          {
            title: 'nested',
            specs: [
              { title: 'clicks > once', file: 'chart.spec.ts', tests: [{ projectName: 'webkit' }] },
            ],
          },
        ],
      },
    ],
  }
  const collected = collectCases(report)
  expect(collected).toEqual([{ file: 'chart.spec.ts', titlePath: ['nested', 'clicks > once'] }])
  expect(testList(collected, 'webkit')).toBe('[webkit] › chart.spec.ts › nested › clicks > once\n')
})

test('rejects incomplete collection and duplicate test identities instead of losing coverage', () => {
  expect(() => collectCases({ suites: [] })).toThrow('empty suite')
  expect(() => collectCases({ errors: [{ message: 'load error' }] })).toThrow('complete suite')
  const spec = { title: 'same', file: 'chart.spec.ts' }
  expect(() => collectCases({ suites: [{ specs: [spec, spec] }] })).toThrow('Duplicate')
  expect(() => partitionCases(cases, '')).toThrow('seed')
})

test('verifies receipts from all browser jobs and rejects inconsistent or incomplete coverage', () => {
  const plan = createPlan(cases, 'run-123')
  const receipts = Object.fromEntries(partitions.map(({ id }) => [id, structuredClone(plan)]))
  expect(verifyPlans(receipts)).toMatchObject({ seed: 'run-123', total: 254 })
  receipts['firefox-1'].seed = 'different-run'
  expect(() => verifyPlans(receipts)).toThrow('disagreed')
  const duplicate = structuredClone(plan)
  duplicate.assignments['webkit-1'][0] = duplicate.assignments['firefox-1'][0]
  expect(() =>
    verifyPlans(Object.fromEntries(partitions.map(({ id }) => [id, duplicate]))),
  ).toThrow('duplicated')
})

test('rejects empty or tampered plans even when all browser jobs agree', () => {
  const receipts = (plan: object) => Object.fromEntries(partitions.map(({ id }) => [id, plan]))
  expect(() => verifyPlans(receipts({ seed: 'empty', total: 0, assignments: {} }))).toThrow('empty')
  const plan = createPlan(cases, 'run-123')
  plan.assignments['firefox-1'].push(...plan.assignments['webkit-1'].splice(0, 20))
  expect(() => verifyPlans(receipts(plan))).toThrow('duration-balanced plan')
})

// A matrix/runner mismatch can install one browser but execute another, or leave
// a partition unscheduled. Check the workflow's actual pairings against the runner.
test('keeps the workflow matrix aligned with every partition and its browser', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8')
  const matrix = [...workflow.matchAll(/- partition: (\S+)\s+browser: (\S+)/g)].map(
    ([, id, browser]) => ({ id, browser }),
  )
  expect(matrix).toEqual(partitions)
})

test('requires receipts from both partitions of repeated browsers', () => {
  const plan = createPlan(cases, 'run-123')
  const receipts = Object.fromEntries(partitions.map(({ id }) => [id, plan]))
  delete receipts['webkit-2']
  expect(() => verifyPlans(receipts)).toThrow('disagreed')
})

// Equal case counts can hide a long tail. Heavy cases must occupy different jobs.
test('balances historical duration instead of requiring equal case counts', () => {
  const catalogue = cases.slice(0, 54)
  const timings = {
    version: 1,
    tests: Object.fromEntries(
      catalogue.map((test, index) => [
        caseId(test),
        Object.fromEntries(
          ['webkit', 'firefox', 'chromium'].map(browser => [browser, index < 4 ? 100_000 : 1000]),
        ),
      ]),
    ),
  }
  const plan = createPlan(catalogue, 'weighted-run', timings)
  expect(Object.values(plan.assignments).flat().map(caseId).sort()).toEqual(
    catalogue.map(caseId).sort(),
  )
  const heavy = new Set(catalogue.slice(0, 4).map(caseId))
  expect(
    Object.values(plan.assignments).every(
      group => group.filter(test => heavy.has(caseId(test))).length <= 1,
    ),
  ).toBe(true)
  expect(Math.max(...Object.values(plan.estimatedMs))).toBe(100_000)
  expect(createPlan([...catalogue].reverse(), 'weighted-run', timings)).toEqual(plan)
  const receipts = Object.fromEntries(partitions.map(({ id }) => [id, plan]))
  expect(verifyPlans(receipts, timings).total).toBe(54)
  expect(() => verifyPlans(receipts)).toThrow('duration-balanced plan')
})

test('accounts for browser-specific duration and rotates seeded ties', () => {
  const catalogue = cases.slice(0, 100)
  const timings = {
    version: 1,
    tests: Object.fromEntries(
      catalogue.map(test => [caseId(test), { webkit: 800, firefox: 400, chromium: 200 }]),
    ),
  }
  const plan = createPlan(catalogue, 'browser-cost', timings)
  const loads = Object.values(plan.estimatedMs) as number[]
  expect(Math.max(...loads) - Math.min(...loads)).toBeLessThanOrEqual(800)
  expect(plan.assignments['chromium-1'].length).toBeGreaterThan(plan.assignments['webkit-1'].length)
  expect(createPlan(catalogue, 'different-seed', timings).assignments).not.toEqual(plan.assignments)
})

test('uses measured fallbacks for unseen browsers and new cases, and rejects invalid samples', () => {
  const timings = {
    version: 1,
    tests: {
      [caseId(cases[0])]: { firefox: 1000, webkit: 2000 },
      [caseId(cases[1])]: { firefox: 2000 },
    },
  }
  const estimate = createDurationEstimator(timings)
  expect(estimate(cases[0], 'firefox')).toBe(1000)
  expect(estimate(cases[0], 'chromium')).toBe(1500)
  expect(estimate({ ...cases[0], titlePath: ['new'] }, 'webkit')).toBe(2000)
  expect(estimate({ file: 'new.spec.ts', titlePath: ['new'] }, 'firefox')).toBe(1500)
  expect(createDurationEstimator()(cases[0], 'chromium')).toBe(1000)
  expect(() => createDurationEstimator({ version: 2, tests: {} })).toThrow('snapshot')
  expect(() =>
    createDurationEstimator({ version: 1, tests: { [caseId(cases[0])]: { chromium: 0 } } }),
  ).toThrow('positive')
})

test('applies audited browser calibration to measured and fallback estimates', () => {
  const timings = {
    version: 1,
    tests: { [caseId(cases[0])]: { firefox: 1000 } },
    calibration: { factors: { firefox: 1.5 } },
  }
  const estimate = createDurationEstimator(timings)
  expect(estimate(cases[0], 'firefox')).toBe(1500)
  expect(estimate({ file: 'new.spec.ts', titlePath: ['new'] }, 'firefox')).toBe(1500)
  expect(() =>
    createDurationEstimator({ ...timings, calibration: { factors: { firefox: 0 } } }),
  ).toThrow('calibration')
})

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
  expect(partitions.map(({ id }) => assignments[id].length)).toEqual([51, 51, 51, 51, 50])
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
  const plan = {
    seed: 'run-123',
    total: cases.length,
    assignments: partitionCases(cases, 'run-123'),
  }
  const receipts = Object.fromEntries(partitions.map(({ id }) => [id, structuredClone(plan)]))
  expect(verifyPlans(receipts)).toEqual({
    seed: 'run-123',
    total: 254,
    counts: [51, 51, 51, 51, 50],
  })
  receipts['firefox-1'].seed = 'different-run'
  expect(() => verifyPlans(receipts)).toThrow('disagreed')
  const duplicate = structuredClone(plan)
  duplicate.assignments['webkit-1'][0] = duplicate.assignments['firefox-1'][0]
  expect(() =>
    verifyPlans(Object.fromEntries(partitions.map(({ id }) => [id, duplicate]))),
  ).toThrow('duplicated')
})

test('rejects empty or uneven receipts even when all browser jobs agree', () => {
  const receipts = (plan: object) => Object.fromEntries(partitions.map(({ id }) => [id, plan]))
  expect(() => verifyPlans(receipts({ seed: 'empty', total: 0, assignments: {} }))).toThrow('empty')
  const assignments = partitionCases(cases, 'run-123')
  assignments['firefox-1'].push(...assignments['webkit-1'].splice(0, 20))
  expect(() =>
    verifyPlans(receipts({ seed: 'run-123', total: cases.length, assignments })),
  ).toThrow('Unbalanced')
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
  const plan = {
    seed: 'run-123',
    total: cases.length,
    assignments: partitionCases(cases, 'run-123'),
  }
  const receipts = Object.fromEntries(partitions.map(({ id }) => [id, plan]))
  delete receipts['webkit-2']
  expect(() => verifyPlans(receipts)).toThrow('disagreed')
})

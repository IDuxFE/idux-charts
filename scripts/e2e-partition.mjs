/**
 * Pure catalogue/assignment helpers shared by the CI runner and receipt verifier.
 * Identify cases by file + full title path, excluding browser-specific project names.
 * Seeded SHA-256 ranking rotates browser assignments without non-reproducible randomness.
 * Round-robin gives counts differing by at most one; it does not balance execution time.
 */
import { createHash } from 'node:crypto'

// Five equally sized jobs keep the default macOS runner pool busy. Chromium
// also runs the deterministic CJK regression in its workflow job.
export const partitions = [
  { id: 'webkit-1', browser: 'webkit' },
  { id: 'firefox-1', browser: 'firefox' },
  { id: 'chromium-1', browser: 'chromium' },
  { id: 'webkit-2', browser: 'webkit' },
  { id: 'firefox-2', browser: 'firefox' },
]

export function collectCases(report) {
  if (report.errors?.length) throw new Error('Playwright could not collect the complete suite')
  const cases = []
  function visit(suite, titles) {
    for (const spec of suite.specs ?? []) {
      const titlePath = [...titles, spec.title]
      cases.push({ file: spec.file.replaceAll('\\', '/'), titlePath })
    }
    for (const child of suite.suites ?? []) visit(child, [...titles, child.title])
  }
  // Top-level suites represent files, which already have their own list token.
  for (const suite of report.suites ?? []) visit(suite, [])
  if (!cases.length) throw new Error('Cannot partition an empty suite')
  const ids = cases.map(caseId)
  if (new Set(ids).size !== ids.length) throw new Error('Duplicate test identities in the suite')
  return cases
}

export function caseId(test) {
  return JSON.stringify([test.file, ...test.titlePath])
}

export function partitionCases(cases, seed) {
  if (!seed) throw new Error('Expected a nonempty partition seed')
  // Hash each identity independently so collection order cannot change a run's plan.
  const ranked = cases.map(test => ({
    test,
    rank: createHash('sha256')
      .update(JSON.stringify([seed, caseId(test)]))
      .digest('hex'),
  }))
  ranked.sort(
    (left, right) =>
      left.rank.localeCompare(right.rank) || caseId(left.test).localeCompare(caseId(right.test)),
  )
  const assignments = Object.fromEntries(partitions.map(({ id }) => [id, []]))
  ranked.forEach(({ test }, index) =>
    assignments[partitions[index % partitions.length].id].push(test),
  )
  return assignments
}

export function testList(cases, browser) {
  return (
    cases.map(test => `[${browser}] › ${test.file} › ${test.titlePath.join(' › ')}`).join('\n') +
    '\n'
  )
}

export function verifyPlans(plans) {
  // Every runner collected independently; reject drift before counting assignments.
  const reference = plans[partitions[0].id]
  if (
    !reference ||
    partitions.some(({ id }) => JSON.stringify(plans[id]) !== JSON.stringify(reference))
  ) {
    throw new Error('Browser jobs disagreed on the complete assignment')
  }
  if (!reference.seed || !Number.isInteger(reference.total) || reference.total <= 0) {
    throw new Error('Invalid or empty browser assignment')
  }
  const groups = partitions.map(({ id }) => reference.assignments?.[id])
  if (groups.some(group => !Array.isArray(group))) throw new Error('Missing browser assignment')
  const ids = groups.flat().map(caseId)
  if (ids.length !== reference.total || new Set(ids).size !== reference.total) {
    throw new Error('Browser assignment dropped or duplicated cases')
  }
  const counts = groups.map(group => group.length)
  if (Math.max(...counts) - Math.min(...counts) > 1)
    throw new Error('Unbalanced browser assignment')
  return { seed: reference.seed, total: reference.total, counts }
}

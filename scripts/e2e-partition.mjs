/**
 * Pure catalogue/assignment helpers shared by the CI runner and receipt verifier.
 * Identify cases by file + full title path, excluding browser-specific project names.
 * Longest estimated cases run first on the least-loaded partition.
 * Seeded SHA-256 tie breaking preserves reproducibility without fixing browser assignments.
 */
import { createHash } from 'node:crypto'

// Five jobs share the macOS pool; case counts may differ to balance estimated time. Chromium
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

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const emptyTimings = { version: 1, tests: {} }

/** Missing browser samples use the case median scaled by paired browser history.
 * New cases use same-file/browser medians, then suite medians (1s without history).
 * These conservative fallbacks keep new tests scheduled without fabricated timings.
 */
export function createDurationEstimator(timings = emptyTimings) {
  if (timings.version !== 1 || !timings.tests || typeof timings.tests !== 'object')
    throw new Error('Unsupported E2E timing snapshot')
  const files = new Map()
  const suite = {}
  const ratios = {}
  for (const [id, browsers] of Object.entries(timings.tests)) {
    const identity = JSON.parse(id)
    if (
      !Array.isArray(identity) ||
      identity.length < 2 ||
      identity.some(token => typeof token !== 'string')
    )
      throw new Error('Invalid timing case identity')
    const values = Object.values(browsers)
    if (!values.length || values.some(value => !Number.isFinite(value) || value <= 0))
      throw new Error('Expected positive finite timing samples')
    const file = files.get(identity[0]) ?? {}
    for (const [browser, duration] of Object.entries(browsers)) {
      if (!['webkit', 'firefox', 'chromium'].includes(browser))
        throw new Error('Unknown timing browser')
      file[browser] ??= []
      suite[browser] ??= []
      ratios[browser] ??= []
      file[browser].push(duration)
      suite[browser].push(duration)
      ratios[browser].push(duration / median(values))
    }
    files.set(identity[0], file)
  }
  const factors = timings.calibration?.factors ?? {}
  if (Object.values(factors).some(value => !Number.isFinite(value) || value <= 0))
    throw new Error('Expected positive finite browser calibration factors')
  return (test, browser) => {
    const sample = timings.tests[caseId(test)]
    const calibrate = duration => Math.max(1, Math.round(duration * (factors[browser] ?? 1)))
    if (sample?.[browser]) return calibrate(sample[browser])
    const scale = ratios[browser]?.length ? median(ratios[browser]) : 1
    if (sample) return calibrate(median(Object.values(sample)) * scale)
    const file = files.get(test.file)
    const fallback = file?.[browser] ?? suite[browser] ?? Object.values(suite).flat()
    return calibrate(fallback.length ? median(fallback) : 1000)
  }
}

export function partitionCases(cases, seed, timings = emptyTimings) {
  if (!seed) throw new Error('Expected a nonempty partition seed')
  const estimate = createDurationEstimator(timings)
  const rank = value =>
    createHash('sha256')
      .update(JSON.stringify([seed, value]))
      .digest('hex')
  const ranked = cases.map(test => ({
    test,
    duration: median(['webkit', 'firefox', 'chromium'].map(browser => estimate(test, browser))),
    rank: rank(caseId(test)),
  }))
  ranked.sort(
    (a, b) =>
      b.duration - a.duration ||
      a.rank.localeCompare(b.rank) ||
      caseId(a.test).localeCompare(caseId(b.test)),
  )
  const assignments = Object.fromEntries(partitions.map(({ id }) => [id, []]))
  const loads = Object.fromEntries(partitions.map(({ id }) => [id, 0]))
  for (const { test } of ranked) {
    const selected = [...partitions].sort(
      (a, b) =>
        loads[a.id] - loads[b.id] ||
        rank([caseId(test), a.id]).localeCompare(rank([caseId(test), b.id])),
    )[0]
    assignments[selected.id].push(test)
    loads[selected.id] += estimate(test, selected.browser)
  }
  return assignments
}

export function createPlan(cases, seed, timings = emptyTimings) {
  const assignments = partitionCases(cases, seed, timings)
  const estimate = createDurationEstimator(timings)
  return {
    seed,
    total: cases.length,
    timingsDigest: createHash('sha256').update(JSON.stringify(timings)).digest('hex'),
    estimatedMs: Object.fromEntries(
      partitions.map(({ id, browser }) => [
        id,
        assignments[id].reduce((sum, test) => sum + estimate(test, browser), 0),
      ]),
    ),
    assignments,
  }
}

export function testList(cases, browser) {
  return (
    cases.map(test => `[${browser}] › ${test.file} › ${test.titlePath.join(' › ')}`).join('\n') +
    '\n'
  )
}

export function verifyPlans(plans, timings = emptyTimings) {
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
  const expected = createPlan(groups.flat(), reference.seed, timings)
  if (JSON.stringify(reference) !== JSON.stringify(expected))
    throw new Error('Browser assignment differs from the duration-balanced plan')
  return {
    seed: reference.seed,
    total: reference.total,
    counts: groups.map(group => group.length),
    estimatedMs: expected.estimatedMs,
  }
}

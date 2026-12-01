/**
 * Refresh the reviewed timing snapshot from downloaded main-suite JSON reports.
 * Entry: node scripts/e2e-update-timings.mjs <report-directory> [output.json].
 * Only successful first attempts contribute: retries/timeouts distort scheduling.
 * Refresh explicitly in a PR; running CI never trusts mutable external timings.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { caseId, median } from './e2e-partition.mjs'

export function buildTimings(reports) {
  const samples = new Map()
  const sources = new Map()
  const runs = new Map()
  for (const report of reports) {
    if (report.errors?.length) throw new Error('Cannot use a report with collection errors')
    const ci = report.config?.metadata?.ci
    if (ci?.buildHref && ci?.commitHash) sources.set(ci.buildHref, ci.commitHash)
    const run = runs.get(ci?.buildHref) ?? {
      run: ci?.buildHref,
      startedAt: '',
      samples: [],
      ids: new Set(),
      totals: new Set(),
    }
    if (ci?.buildHref) {
      run.startedAt = [run.startedAt, report.stats?.startTime ?? ''].sort().at(-1)
      if (Number.isInteger(report.catalogueTotal) && report.catalogueTotal > 0)
        run.totals.add(report.catalogueTotal)
      runs.set(ci.buildHref, run)
    }
    function visit(suite, titles) {
      for (const spec of suite.specs ?? []) {
        const id = caseId({
          file: spec.file.replaceAll('\\', '/'),
          titlePath: [...titles, spec.title],
        })
        for (const test of spec.tests ?? []) {
          if (!['webkit', 'firefox', 'chromium'].includes(test.projectName)) continue
          run.ids.add(id)
          if (test.expectedStatus !== 'passed') continue
          const first = test.results?.find(result => result.retry === 0)
          if (first?.status !== 'passed' || !Number.isFinite(first.duration) || first.duration <= 0)
            continue
          const browsers = samples.get(id) ?? {}
          browsers[test.projectName] ??= []
          browsers[test.projectName].push(first.duration)
          samples.set(id, browsers)
          run.samples.push({ id, browser: test.projectName, duration: first.duration })
        }
      }
      for (const child of suite.suites ?? []) visit(child, [...titles, child.title])
    }
    for (const suite of report.suites ?? []) visit(suite, [])
  }
  if (!samples.size) throw new Error('No successful first-attempt timing samples')
  const tests = Object.fromEntries(
    [...samples]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, browsers]) => [
        id,
        Object.fromEntries(
          Object.entries(browsers)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([browser, values]) => [browser, Math.round(median(values))]),
        ),
      ]),
  )
  // Recent complete browser runs calibrate systematic engine/runner drift.
  // Two runs and median ratios resist a single slow case or one slow runner.
  // A partial download must not become the calibration reference.
  const recent = [...runs.values()]
    .filter(
      run =>
        run.totals.size === 1 &&
        run.ids.size === [...run.totals][0] &&
        ['webkit', 'firefox', 'chromium'].every(browser =>
          run.samples.some(sample => sample.browser === browser),
        ),
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.run.localeCompare(a.run))
    .slice(0, 2)
  const ratios = {}
  for (const run of recent) {
    for (const { id, browser, duration } of run.samples) {
      ratios[browser] ??= []
      ratios[browser].push(duration / tests[id][browser])
    }
  }
  return {
    version: 1,
    sources: [...sources]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([run, commit]) => ({ run, commit })),
    ...(recent.length
      ? {
          calibration: {
            runs: recent.map(run => run.run),
            samples: Object.fromEntries(
              Object.entries(ratios)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([browser, values]) => [browser, values.length]),
            ),
            factors: Object.fromEntries(
              Object.entries(ratios)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([browser, values]) => [
                  browser,
                  Math.max(0.001, Math.round(median(values) * 1000) / 1000),
                ]),
            ),
          },
        }
      : {}),
    tests,
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, output = 'e2e/timings.json', ...extra] = process.argv.slice(2)
  if (!directory || extra.length) throw new Error('Expected a report directory and optional output')
  const files = readdirSync(directory, { recursive: true }).sort()
  const timings = buildTimings(
    files
      .filter(file => basename(file) === 'results.json' && !file.split(sep).includes('cjk-visual'))
      .map(file => {
        const report = JSON.parse(readFileSync(join(directory, file), 'utf8'))
        const parent = dirname(file)
        const artifact = basename(parent) === 'test-results' ? dirname(parent) : parent
        const prefix = artifact === '.' ? '' : artifact + sep
        const receipts = files.filter(
          candidate => candidate.startsWith(prefix) && candidate.endsWith('-assignments.json'),
        )
        const totals = new Set(
          receipts.map(receipt => JSON.parse(readFileSync(join(directory, receipt), 'utf8')).total),
        )
        // Receipts prove the catalogue denominator; all result IDs must also be
        // present before a run can calibrate browser drift. Bare JSON still
        // contributes timing samples, but cannot claim a complete calibration run.
        if (totals.size === 1) report.catalogueTotal = [...totals][0]
        return report
      }),
  )
  if (!timings.sources.length)
    throw new Error('CI run/commit provenance is required for the snapshot')
  writeFileSync(output, JSON.stringify(timings, null, 2) + '\n')
  console.log(
    `Recorded ${Object.keys(timings.tests).length} cases from ${timings.sources.length} CI runs`,
  )
}

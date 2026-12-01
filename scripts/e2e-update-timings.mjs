/**
 * Refresh the reviewed timing snapshot from downloaded main-suite JSON reports.
 * Entry: node scripts/e2e-update-timings.mjs <report-directory> [output.json].
 * Only successful first attempts contribute: retries/timeouts distort scheduling.
 * Refresh explicitly in a PR; running CI never trusts mutable external timings.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { caseId, median } from './e2e-partition.mjs'

export function buildTimings(reports) {
  const samples = new Map()
  const sources = new Map()
  for (const report of reports) {
    if (report.errors?.length) throw new Error('Cannot use a report with collection errors')
    const ci = report.config?.metadata?.ci
    if (ci?.buildHref && ci?.commitHash) sources.set(ci.buildHref, ci.commitHash)
    function visit(suite, titles) {
      for (const spec of suite.specs ?? []) {
        const id = caseId({
          file: spec.file.replaceAll('\\', '/'),
          titlePath: [...titles, spec.title],
        })
        for (const test of spec.tests ?? []) {
          if (!['webkit', 'firefox', 'chromium'].includes(test.projectName)) continue
          if (test.expectedStatus !== 'passed') continue
          const first = test.results?.find(result => result.retry === 0)
          if (first?.status !== 'passed' || !Number.isFinite(first.duration) || first.duration <= 0)
            continue
          const browsers = samples.get(id) ?? {}
          browsers[test.projectName] ??= []
          browsers[test.projectName].push(first.duration)
          samples.set(id, browsers)
        }
      }
      for (const child of suite.suites ?? []) visit(child, [...titles, child.title])
    }
    for (const suite of report.suites ?? []) visit(suite, [])
  }
  if (!samples.size) throw new Error('No successful first-attempt timing samples')
  return {
    version: 1,
    sources: [...sources]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([run, commit]) => ({ run, commit })),
    tests: Object.fromEntries(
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
    ),
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, output = 'e2e/timings.json', ...extra] = process.argv.slice(2)
  if (!directory || extra.length) throw new Error('Expected a report directory and optional output')
  const files = readdirSync(directory, { recursive: true })
    .filter(file => file.endsWith('results.json'))
    .sort()
  const timings = buildTimings(
    files.map(file => JSON.parse(readFileSync(join(directory, file), 'utf8'))),
  )
  if (!timings.sources.length)
    throw new Error('CI run/commit provenance is required for the snapshot')
  writeFileSync(output, JSON.stringify(timings, null, 2) + '\n')
  console.log(
    `Recorded ${Object.keys(timings.tests).length} cases from ${timings.sources.length} CI runs`,
  )
}

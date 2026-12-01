/**
 * Fail the final CI gate if downloaded browser receipts disagree or lose coverage.
 * Entry: node scripts/e2e-verify-plans.mjs <downloaded-artifact-directory>.
 * Requires exactly one receipt per partition, one shared seed/catalogue and no duplicates.
 * Keep browser-plans artifact names aligned with .github/actions/browser-reports.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { partitions, verifyPlans } from './e2e-partition.mjs'

const directory = process.argv[2]
if (!directory) throw new Error('Expected the downloaded browser plan directory')
// download-artifact extracts each matching artifact into its own subdirectory.
const files = readdirSync(directory, { recursive: true })
const plans = Object.fromEntries(
  partitions.map(({ id }) => {
    const matches = files.filter(file => basename(file) === `${id}-assignments.json`)
    if (matches.length !== 1) throw new Error(`Expected exactly one assignment from ${id}`)
    return [id, JSON.parse(readFileSync(join(directory, matches[0]), 'utf8'))]
  }),
)
const timings = JSON.parse(readFileSync(new URL('../e2e/timings.json', import.meta.url), 'utf8'))
const result = verifyPlans(plans, timings)
console.log(
  `Verified all ${result.total} cases exactly once; seed=${result.seed}; ${partitions.map(({ id }, index) => `${id}=${result.counts[index]} (${(result.estimatedMs[id] / 1000).toFixed(1)}s estimated)`).join(', ')}`,
)

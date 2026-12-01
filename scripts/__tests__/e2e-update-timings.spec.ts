// @vitest-environment node
import { expect, test } from 'vitest'
import { buildTimings } from '../e2e-update-timings.mjs'
import { caseId } from '../e2e-partition.mjs'

const report = (duration: number, status = 'passed', retry = 0) => ({
  catalogueTotal: 1,
  stats: { startTime: '2026-01-01T00:00:00Z' },
  config: {
    metadata: {
      ci: {
        buildHref: 'https://github.com/IDuxFE/idux-charts/actions/runs/123',
        commitHash: 'sha',
      },
    },
  },
  suites: [
    {
      title: 'chart.spec.ts',
      suites: [
        {
          title: 'nested',
          specs: [
            {
              file: 'chart.spec.ts',
              title: 'case',
              tests: [
                {
                  projectName: 'webkit',
                  expectedStatus: 'passed',
                  results: [{ status, duration, retry }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
})

test('uses medians of successful first attempts and keeps run provenance', () => {
  const timings = buildTimings([
    report(100),
    report(300),
    report(10_000),
    report(30_000, 'timedOut'),
    report(99_000, 'passed', 1),
  ])
  expect(timings.tests).toEqual({
    [caseId({ file: 'chart.spec.ts', titlePath: ['nested', 'case'] })]: { webkit: 300 },
  })
  expect(timings.sources).toHaveLength(1)
  expect(timings.sources[0].commit).toBe('sha')
  expect(buildTimings([report(300), report(100)]).tests).toEqual(
    buildTimings([report(100), report(300)]).tests,
  )
})

test('rejects empty/error reports and invalid successful durations', () => {
  expect(() => buildTimings([])).toThrow('No successful')
  expect(() => buildTimings([{ errors: [{}] }])).toThrow('collection errors')
  expect(() => buildTimings([report(0), report(-1), report(NaN)])).toThrow('No successful')
})

test('calibrates from the latest two multi-browser runs, preserving sample sources and ignoring partial references', () => {
  const reports = [1, 2, 3].flatMap(run =>
    ['webkit', 'firefox', 'chromium'].map(browser => {
      const value = report(run === 3 && browser === 'firefox' ? 300 : 100)
      value.config.metadata.ci.buildHref = `https://github.com/IDuxFE/idux-charts/actions/runs/${run}`
      value.stats = { startTime: `2026-01-0${run}T00:00:00Z` }
      value.suites[0].suites[0].specs[0].tests[0].projectName = browser
      return value
    }),
  )
  const partial = report(500)
  partial.config.metadata.ci.buildHref = 'https://github.com/IDuxFE/idux-charts/actions/runs/4'
  partial.stats = { startTime: '2026-01-04T00:00:00Z' }
  partial.suites[0].suites[0].specs[0].title = 'new partial case'
  const incomplete = ['webkit', 'firefox', 'chromium'].map(browser => {
    const value = structuredClone(partial)
    value.catalogueTotal = 2
    value.suites[0].suites[0].specs[0].tests[0].projectName = browser
    return value
  })
  const timings = buildTimings([...reports, ...incomplete])
  expect(timings.calibration.runs.map(url => url.split('/').at(-1))).toEqual(['3', '2'])
  expect(timings.calibration.factors).toEqual({ chromium: 1, firefox: 2, webkit: 1 })
  expect(timings.calibration.samples).toEqual({ chromium: 2, firefox: 2, webkit: 2 })
  expect(buildTimings([...reports, ...incomplete].reverse())).toEqual(timings)
})

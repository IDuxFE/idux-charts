// @vitest-environment node
import { expect, test } from 'vitest'
import { buildTimings } from '../e2e-update-timings.mjs'
import { caseId } from '../e2e-partition.mjs'

const report = (duration: number, status = 'passed', retry = 0) => ({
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

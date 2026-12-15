/**
 * Opt-in instrumentation for packed libraries exercised by the Vue Playgrounds.
 * All library Vite configs install this plugin; CHARTS_COVERAGE=1 enables counters.
 * Ordinary release builds remain uninstrumented. Original-source maps and relative
 * paths let scripts/merge-coverage.mjs combine macOS execution with Linux unit data.
 */
import { relative, resolve } from 'node:path'
import { createInstrumenter } from 'istanbul-lib-instrument'
import type { Plugin } from 'vite'

/** Instrument library modules after TypeScript erasure, retaining their source maps. */
export function playgroundCoverage(): Plugin {
  const root = resolve(import.meta.dirname, '..')
  return {
    name: 'idux-playground-coverage',
    apply: 'build',
    // Istanbul consumes JavaScript after Vue/TypeScript transforms, not raw TS.
    enforce: 'post',
    config() {
      // Rolldown only retains the TypeScript mappings when build sourcemaps are enabled.
      if (process.env.CHARTS_COVERAGE === '1') return { build: { sourcemap: 'hidden' } }
    },
    transform(code, id) {
      if (process.env.CHARTS_COVERAGE !== '1') return
      const file = relative(root, id).replaceAll('\\', '/')
      // Exclude consumers, third-party code and generated output from the denominator.
      if (
        !/^packages\/(core|plots|charts)\/.*\.tsx?$/.test(file) ||
        /(?:\.d\.ts$|\/__tests__\/|\/dist\/|\/vite\.config\.ts$)/.test(file)
      )
        return
      const sourceMap = this.getCombinedSourcemap()
      const instrumenter = createInstrumenter({
        esModules: true,
        produceSourceMap: true,
      })
      const instrumented = instrumenter.instrumentSync(
        code,
        file,
        // Compose prior transforms so browser counters map back to library sources.
        sourceMap as unknown as Parameters<typeof instrumenter.instrumentSync>[2],
      )
      if (!sourceMap.mappings && Object.keys(instrumenter.lastFileCoverage().statementMap).length) {
        throw new Error(`Missing playground coverage source map: ${file}`)
      }
      return { code: instrumented, map: JSON.stringify(instrumenter.lastSourceMap()) }
    },
  }
}

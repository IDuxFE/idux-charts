# Chart Compatibility Playgrounds

English | [简体中文](README.zh.md)

`vue2` uses Vue 2.6.14 with Composition API, and `vue3` uses Vue 3. Each application is an independent pnpm workspace with its own dependencies, lockfile, build configuration, and E2E tests. Neither inherits the root application configuration.

Both applications use Vite 8 and require Node.js >= 22.12.0 and pnpm >= 9.

pnpm 9 reads local tarball overrides from each application's `package.json#pnpm.overrides`; newer versions read them from `pnpm-workspace.yaml`. Keep both in sync, along with the peer dependency settings in `.npmrc` and the workspace configuration. Overrides target transitive dependencies only, preserving relative paths for frozen installs with pnpm 9.0.0. pnpm 9/10 allows required install scripts through `package.json#pnpm.onlyBuiltDependencies`; pnpm 11 uses `allowBuilds` in the workspace configuration.

## First run / Verify local changes

Run from the repository root:

```sh
pnpm playgrounds:prepare
```

This builds the libraries, packages core, plots, and charts, copies the tarballs into both applications' `vendor/` directories, and installs each application separately. All chart dependencies, including transitive dependencies, resolve through local tarballs without linking source files or the parent `node_modules`. Run this command again after changing the libraries to avoid testing outdated artifacts.

Then run either application independently:

```sh
cd playgrounds/vue2 # or playgrounds/vue3
pnpm dev
pnpm build
pnpm exec playwright install chromium # Install the browser on first use
pnpm test:e2e
```

The examples include bar, line, and pie charts, with controls for data and title updates, adding and removing attributes, loading, theme switching, width changes, and unmounting/remounting.

## Automated regression tests

```sh
# Repository root: package and install the latest code, then run both E2E suites
pnpm test:playgrounds

# Full suite: existing unit tests, site E2E tests, and both playgrounds
pnpm test
```

E2E tests run Chromium against production builds to verify actual SVG rendering, ECharts options, data updates, dynamic attributes, loading, theme recreation, resizing, click events, and remounting. They also collect page and console errors. Each application generates its own HTML report with screenshots after theme switching, retaining screenshots on failure; CI records traces on the first retry, while local runs retain failure traces. Visual tests maintain default and dark theme baselines for bar, line, and pie charts: 12 screenshots across both applications. Comparisons use `toHaveScreenshot` with a maximum pixel difference ratio of 0.5%, matching the existing site tests.

Do not commit application lockfiles, `vendor/`, build artifacts, or test output. The root workspace excludes the playground applications; root lint and format checks include their tracked source and configuration files. Root tests invoke their independent suites explicitly. Do not add workspace dependencies, source aliases, or linked library directories to these applications.

## Update visual baselines

Screenshots live in each application's `e2e/visual.spec.js-snapshots/` directory and should be committed. Normal tests only compare screenshots; they do not accept changes automatically. After confirming that a visual change is expected, run this in the relevant application directory:

```sh
pnpm test:e2e:update
```

Review the updated screenshots before committing. Do not update baselines to bypass unexpected regressions. Screenshot filenames include browser and operating system identifiers; comparisons require the same operating system and browser version. Generate and review separate baselines when adding a new platform.

## CI conventions

Tests use production builds and independent preview servers, without reusing development servers or enabling HMR. Local Playground runs build before starting the preview; the macOS CI visual job reuses the Ubuntu build described below. The site is served at `/`, matching `https://charts.idux.site/`. Playwright manages the servers.

Install root dependencies first, then install the browsers and system dependencies required by the pinned Playwright version:

```sh
pnpm exec playwright install --with-deps
CI=true pnpm test
```

If you need a download mirror, you can try [npmmirror](https://registry.npmmirror.com/-/binary/playwright) by setting `PLAYWRIGHT_DOWNLOAD_HOST` for the install command:

```sh
PLAYWRIGHT_DOWNLOAD_HOST=https://registry.npmmirror.com/-/binary/playwright pnpm exec playwright install chromium
```

`pnpm test` handles library packaging, dependency installation for both independent playgrounds, application builds, unit tests, behavior tests, and screenshot comparisons. There is no need to run `pnpm start` beforehand. Pin Node.js, pnpm, Playwright, the operating system, and fonts in CI.

CI separates execution by platform:

- `playground-tests` builds and installs each packed consumer on Ubuntu, runs all tests except the two light/dark visual cases, and uploads its instrumented `dist/` and functional coverage.
- `playground-visuals` downloads both builds on macOS and runs `visual.spec.js` for each application. `IDUX_PLAYGROUND_PREBUILT=1` skips rebuilding; use it only with freshly supplied consumer assets. The prebuilt path invokes the isolated root Playwright runtime and Vite preview with inline configuration directly, avoiding pnpm auto-installation in consumers without tarballs or dependencies. The job collects visual-test coverage and reports, and fails if either application fails.
- `combined-coverage` waits for both stages and unit tests, then merges their counters. The visual job also participates directly in `CI result` and shares macOS capacity with the main E2E partitions.

The committed screenshot baselines target macOS (`darwin`). Moving visual comparisons to Linux requires separately generated and reviewed Linux baselines; do not rename Darwin images or enable `--update-snapshots` in normal CI. Reports and failure artifacts are retained for seven days. See [the pipeline map](../.github/PIPELINES.md#ci-dependencies) for job dependencies.

## Theme and local configuration playground

Open `/?theme` in either app to test Pie, Radar, Gauge and LiquidFill from packed packages. Controls exercise reactive global `PLOT_THEME_TOKEN`, local overrides and removal, number/label styles, Pie auto/native mode and main-series styling, and empty-data recovery. `/?basic` retains the original Pie compatibility scenarios; the default page retains Bar/Line/Pie lifecycle and event tests. Run `pnpm test:playgrounds` from the root after library changes.

The theme page also exercises `CHART_THEME_TOKEN`: mutate a provided ECharts theme object, verify chart reinitialization, apply an explicit per-chart theme and restore inheritance. These checks run against packed artifacts in both Vue 2 and Vue 3.

Root E2E allows four workers locally and two in CI, with each browser project capped at one worker. Each Playground allows four workers locally and one in CI. `pnpm test:playgrounds` builds and packs the library once, installs both apps concurrently, then runs the Vue 2 and Vue 3 suites sequentially. Prepare only one app with `pnpm playgrounds:prepare vue2` or `vue3`. Do not launch multiple root E2E commands in the same checkout: they share build output, preview ports and report directories. CI partitions use isolated runners.

Map lifecycle, geo viewport preservation, aggregate/subpath exports, and helper types are covered by the separate packed-consumer matrix: after `pnpm build:lib`, run `pnpm test:declarations --runtime`. It includes Vue 2.6/2.7/3 and ECharts 5/6; the playground pages above do not include a Map demo.

## Word cloud lifecycle and coverage

Open `/?word-cloud` in either app for the same text, rectangular and bubble fixture. The shared regression checks packed subpath imports, real SVG nodes, selection after data reordering and theme recreation, continuous motion, loading, disposal and remounting. A second case sends actual SVG clicks and checks native tooltips, category filtering and invalid-size recovery. Both cases run in the normal playground CI suites and contribute to combined coverage.

Run `pnpm test:coverage:all` to collect fresh unit and both instrumented consumer results, then merge them into `coverage/combined/`. Unit coverage remains separately available in `coverage/index.html`; a merged report does not replace declaration compatibility or visual baseline checks.

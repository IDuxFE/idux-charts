/**
 * Preview explicitly prebuilt assets using Vite's existing SPA/asset semantics.
 * Entry: node scripts/e2e-preview.mjs <dist-directory> <port> [host] [base-path].
 * Inline configuration avoids loading project build plugins in the minimal runtime.
 */
import { stat } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { preview } from 'vite'

export async function createPreviewServer(directory, base = '/', port = 0, host = '127.0.0.1') {
  const outDir = resolve(directory)
  if (!(await stat(join(outDir, 'index.html'))).isFile())
    throw new Error(`Missing build: ${outDir}`)
  const server = await preview({
    configFile: false,
    envDir: false,
    root: dirname(outDir),
    base,
    publicDir: false,
    appType: 'spa',
    // dist is already the build output. Preview only; no build is run here.
    build: { outDir },
    preview: { host, port, strictPort: true, open: false },
  })
  return server.httpServer
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [directory, port, host = 'localhost', base = '/', ...extra] = process.argv.slice(2)
  if (
    !directory ||
    !/^\d+$/.test(port ?? '') ||
    Number(port) < 1 ||
    Number(port) > 65535 ||
    extra.length
  )
    throw new Error('Expected a dist directory, port (1-65535), optional host and base path')
  const server = await createPreviewServer(directory, base, Number(port), host)
  console.log(`Prebuilt preview: http://${host}:${port}${base}`)
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      server.close(() => process.exit(0))
      server.closeAllConnections()
    })
  }
}

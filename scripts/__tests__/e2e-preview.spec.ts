// @vitest-environment node
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { createPreviewServer } from '../e2e-preview.mjs'

test('serves prebuilt pages/modules/fonts, supports SPA routes, and rejects missing assets and traversal', async () => {
  const root = await mkdtemp(join(tmpdir(), 'idux-preview-test-'))
  const dist = join(root, 'dist')
  await mkdir(join(dist, 'assets'), { recursive: true })
  await writeFile(join(dist, 'index.html'), '<h1>site</h1>')
  await writeFile(join(dist, 'demo.html'), '<h1>fixture</h1>')
  await writeFile(join(dist, 'assets', 'app.js'), 'export const built = true')
  await writeFile(join(dist, 'assets', 'font.woff2'), 'font')
  await writeFile(join(root, 'private.txt'), 'outside')
  const server = await createPreviewServer(dist)
  try {
    const base = `http://127.0.0.1:${server.address().port}`
    expect(await (await fetch(`${base}/chart/bar?theme=dark`)).text()).toBe('<h1>site</h1>')
    expect(await (await fetch(`${base}/demo.html?demo=bar`)).text()).toBe('<h1>fixture</h1>')
    expect(await (await fetch(`${base}//demo.html?demo=bar`)).text()).toBe('<h1>fixture</h1>')
    expect(
      await (
        await fetch(`${base}/0-guide/Introdoction.page.md`, { headers: { accept: 'text/html' } })
      ).text(),
    ).toBe('<h1>site</h1>')
    const module = await fetch(`${base}/assets/app.js`)
    expect(module.headers.get('content-type')).toContain('text/javascript')
    expect(await module.text()).toContain('export const built')
    expect((await fetch(`${base}/assets/font.woff2`)).headers.get('content-type')).toBe(
      'font/woff2',
    )
    const head = await fetch(`${base}/demo.html`, { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(await head.text()).toBe('')
    expect(
      (await fetch(`${base}/assets/missing.js`, { headers: { accept: 'application/javascript' } }))
        .status,
    ).toBe(404)
    expect(await (await fetch(`${base}/%2e%2e%2fprivate.txt`)).text()).not.toBe('outside')
    expect((await fetch(base, { method: 'POST' })).status).toBe(404)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(root, { recursive: true, force: true })
  }
})

test('fails when prebuilt output is missing instead of rebuilding it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'idux-preview-missing-'))
  try {
    await expect(createPreviewServer(root)).rejects.toThrow()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// Local prebuilt checks also support the documentation's project-subpath deployment.
test('mounts SPA routes and assets under a deployment base without exposing root assets', async () => {
  const root = await mkdtemp(join(tmpdir(), 'idux-preview-base-'))
  await writeFile(join(root, 'index.html'), 'subpath site')
  await writeFile(join(root, 'app.js'), 'export const built = true')
  const server = await createPreviewServer(root, '/idux-charts/')
  try {
    const url = `http://127.0.0.1:${server.address().port}`
    expect(await (await fetch(`${url}/idux-charts/components/pie?theme=dark`)).text()).toBe(
      'subpath site',
    )
    expect((await fetch(`${url}/idux-charts/app.js`)).headers.get('content-type')).toContain(
      'text/javascript',
    )
    expect(
      (await fetch(`${url}/app.js`, { headers: { accept: 'application/javascript' } })).status,
    ).toBe(404)
    expect(
      (
        await fetch(`${url}/idux-charts-other/app.js`, {
          headers: { accept: 'application/javascript' },
        })
      ).status,
    ).toBe(404)
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await rm(root, { recursive: true, force: true })
  }
})

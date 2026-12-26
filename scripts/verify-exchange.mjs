import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { launch, appUrl } from './browser.mjs'
import { restore, evaluate } from '../src/project.ts'
import { unpackReply } from '../src/exchange/unpack.ts'

const browser = await launch()
const findings = [],
  errors = [],
  requests = []
const capture = async (p, name) => {
  await p.evaluate(() => document.fonts.ready)
  if (!process.env.CI)
    await p.screenshot({ path: '.local/' + name + '.png', animations: 'disabled' })
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  assert.ok(overflow <= 2, name + ' overflows by ' + overflow)
  const issues = await p.evaluate(async () => {
    const results = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return results.violations.map((v) => [
      v.id,
      v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
    ])
  })
  if (issues.length) findings.push({ name, issues })
}
async function freshPage() {
  const context = await browser.newContext({
    offline: true,
    locale: 'en-US',
    viewport: { width: 1366, height: 900 },
    acceptDownloads: true,
  })
  context.setDefaultTimeout(30000)
  await context.addInitScript({ path: resolve('node_modules/axe-core/axe.min.js') })
  const p = await context.newPage()
  context.on('request', (r) => {
    if (!/^(file:|data:|blob:)/.test(r.url())) requests.push(r.url())
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 200))
  })
  return p
}
function button(p, name) {
  return p.getByRole('button', { name, exact: true })
}
async function take(p, action) {
  const [d] = await Promise.all([p.waitForEvent('download'), action()])
  assert.equal(await d.failure(), null)
  return {
    name: d.suggestedFilename(),
    buffer: await readFile(await d.path()),
    mimeType: 'application/octet-stream',
  }
}
async function save(p) {
  await button(p, 'Save project').click()
  const artifact = await take(p, () => p.locator('.save-options button').last().click())
  await p.locator('dialog').waitFor({ state: 'detached' })
  return artifact
}
const app = await freshPage(),
  supplier = await freshPage(),
  reopened = await freshPage()
const openApp = async (p) => {
  await p.goto(appUrl + '?session=' + Math.random() + '#en')
  await p.locator('.matrix').waitFor()
}
try {
  await mkdir('.local', { recursive: true })
  await openApp(app)
  await button(app, 'Follow-ups').click()
  const mika = app.locator('.request-card').filter({ hasText: 'Mika' })
  await mika.locator('.try-reply summary').click()
  const practice = await take(app, () => button(mika, 'Download practice photo').click())
  assert.equal(practice.name, 'Pebble.jpg')
  await capture(app, 'exchange-requests')
  await button(mika, 'Create form').click()
  await capture(app, 'request-preview')
  const form = await take(app, () => button(app, 'Download form').click())
  assert.match(form.name, /^RowParcel-Mika-.+\.html$/)
  const html = form.buffer.toString()
  assert.doesNotMatch(
    html,
    /ST-101|ST-108|Ethan|Yuna|Photos\/|Inbox\/|_cover\.jpg|Studio collection/,
  )
  assert.match(html, /ST-105/)
  await app.locator('dialog').waitFor({ state: 'detached' })
  const before = await save(app)
  const original = await restore(before.buffer)
  assert.ok(original.batchId && !html.includes(original.batchId))
  const file = async (path) => ({
    name: 'new.jpg',
    buffer: Buffer.from(await original.files.find((f) => f.path === path).blob.arrayBuffer()),
    mimeType: 'image/jpeg',
  })
  const sample = { ...practice, name: 'new.jpg', mimeType: 'image/jpeg' }
  const undersized = await file('Photos/ST-105_cover.jpg')
  const formPath = resolve('.local', form.name)
  await writeFile(formPath, form.buffer)
  await supplier.goto(pathToFileURL(formPath).href)
  const slot = supplier.locator('[data-slot="0"]')
  await slot.waitFor()
  assert.equal(await supplier.locator('[data-slot]').count(), 1)
  await capture(supplier, 'reply-form')
  await slot.locator('input[data-input=add]').setInputFiles(undersized)
  await slot.locator('[data-file="0"][data-state=invalid]').waitFor()
  assert.equal(await supplier.locator('#download').isDisabled(), true)
  await supplier.locator('#language').click()
  await supplier.setViewportSize({ width: 390, height: 844 })
  await capture(supplier, 'reply-invalid-zh')
  await slot.locator('input[data-input=replace]').setInputFiles(sample)
  await slot.locator('[data-file="0"][data-state=ready]').waitFor()
  await capture(supplier, 'reply-ready-zh')
  const reply = await take(supplier, () => supplier.locator('#download').click())
  assert.ok(reply.name.endsWith('-reply.zip'))
  const unpacked = await unpackReply(new Blob([reply.buffer]), 'en')
  assert.equal(unpacked.length, 1)
  assert.equal(unpacked[0].entryId, 'ST-105')
  assert.deepEqual(Buffer.from(await unpacked[0].blob.arrayBuffer()), sample.buffer)
  await openApp(reopened)
  await button(reopened, 'Follow-ups').click()
  const importReply = async () => reopened.locator('[data-reply-input]').setInputFiles(reply)
  await importReply()
  await reopened.getByText(/does not match the batch/).waitFor()
  await openApp(reopened)
  await button(reopened, 'Open project').click()
  await reopened.locator('dialog input[type=file]').setInputFiles(before)
  await reopened.locator('dialog').first().waitFor({ state: 'detached' })
  await button(reopened, 'Follow-ups').click()
  await importReply()
  await reopened.locator('.reply-ignored').waitFor()
  await capture(reopened, 'reply-review')
  await reopened.setViewportSize({ width: 390, height: 844 })
  await capture(reopened, 'reply-review-mobile')
  await reopened.setViewportSize({ width: 1366, height: 900 })
  await button(reopened, 'Add selected (1)').click()
  await reopened.locator('dialog').waitFor({ state: 'detached' })
  await button(reopened, 'Undo').click()
  assert.equal(
    await reopened
      .locator('.request-card')
      .filter({ hasText: 'Mika' })
      .locator('button')
      .filter({ hasText: 'Create form' })
      .count(),
    1,
  )
  await button(reopened, 'Redo').click()
  await importReply()
  await reopened.getByText('Same content in this requirement').waitFor()
  await reopened.getByRole('dialog').locator('footer button').first().click()
  const after = await restore((await save(reopened)).buffer)
  assert.equal(after.files.length, 40)
  const result = evaluate(after)
  assert.equal(result.counts.ready, 8)
  assert.ok(
    result.matches.some(
      (m) => m.asset.path === 'Photos/ST-105_cover.jpg' && m.source === 'ignored',
    ),
  )
  assert.ok(
    result.matches.some(
      (m) =>
        m.source === 'manual' &&
        m.asset.path.endsWith('/new.jpg') &&
        m.targets[0].entryId === 'ST-105',
    ),
  )
  await button(reopened, 'Delivery').click()
  const zip = unzipSync(
    (await take(reopened, () => button(reopened, 'Download ZIP').click())).buffer,
  )
  assert.equal(Object.keys(zip).length, 24)
  assert.ok(
    Object.entries(zip).some(
      ([name, body]) => name.startsWith('ST-105/') && Buffer.from(body).equals(sample.buffer),
    ),
  )
  assert.deepEqual(requests, [])
  assert.deepEqual(errors, [])
  if (findings.length)
    await writeFile('.local/exchange-axe.json', JSON.stringify(findings, null, 2))
  assert.deepEqual(findings, [])
  console.log(
    'Exchange passed · isolated offline contexts · request scope · validation · resume · wrong batch · undo/redo · duplicate reply · original bytes · accessibility',
  )
} catch (error) {
  console.error(
    errors,
    ...(await Promise.all(
      [app, supplier, reopened].map(async (p) => (await p.locator('body').innerText()).slice(-580)),
    )),
  )
  throw error
} finally {
  await browser.close()
}

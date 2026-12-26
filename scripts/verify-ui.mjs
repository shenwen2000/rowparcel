import assert from 'node:assert/strict'
import { readFile, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises'
import { resolve, basename, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import { launch, appUrl } from './browser.mjs'
import { restore, evaluate } from '../src/project.ts'

const browser = await launch()
const context = await browser.newContext({
  offline: true,
  locale: 'en-US',
  viewport: { width: 1440, height: 960 },
  acceptDownloads: true,
})
context.setDefaultTimeout(12000)
const requests = []
const errors = []
context.on('request', (r) => {
  if (!/^(file:|data:|blob:)/.test(r.url())) requests.push(r.url())
})
await context.addInitScript({ path: resolve('node_modules/axe-core/axe.min.js') })
const page = await context.newPage()
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (e) => {
  if (e.type() === 'error') errors.push(e.text().slice(0, 240))
})
const loc = (selector) => page.locator(selector)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = async (name) => button(name).click()
const dialog = () => page.getByRole('dialog').last()
const inDialog = async (name) => dialog().getByRole('button', { name, exact: true }).click()
const checks = async () => {
  const values = await loc('.stat-number').evaluateAll((nodes) =>
    nodes.map((n) => Number(n.firstChild.textContent)),
  )
  assert.equal(values.length, 4)
  return values
}
const download = async (action) => {
  const [d] = await Promise.all([page.waitForEvent('download'), action()])
  assert.equal(await d.failure(), null)
  return { name: d.suggestedFilename(), body: await readFile(await d.path()) }
}
const file = (name, body) => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: Buffer.from(body),
})
const quiet = async () => page.getByRole('dialog').first().waitFor({ state: 'detached' })
const waitFrame = () =>
  page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
const issues = []
async function a11y(label) {
  const output = await page.evaluate(async () => {
    const results = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    })
    return results.violations.map((v) => [
      v.id,
      v.impact,
      v.nodes.length,
      v.nodes.slice(0, 3).map((n) => [n.target, n.failureSummary]),
    ])
  })
  if (output.length) issues.push({ label, output })
}
const go = async (lang = 'en') => {
  await page.goto(appUrl + '?cold=' + Math.random() + '#' + lang)
  await loc('.matrix').waitFor()
  await page.evaluate(() => document.fonts.ready)
  await waitFrame()
}
const capture = async (name) => {
  if (process.env.CI) return
  await waitFrame()
  await page.screenshot({ path: '.local/' + name + '.png', animations: 'disabled' })
}
const applyFiles = async (buffer, name = 'batch.zip') => {
  await dialog().locator('input[accept=".zip"]').setInputFiles(file(name, buffer))
  await inDialog('Check files')
  await quiet()
}
const assertNoOverflow = async () => {
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll('main,.content,.board,.workspace,.modal-inner')].map((node) => [
      node.className,
      node.clientWidth,
      node.scrollWidth,
    ]),
  )
  for (const [name, width, scroll] of sizes)
    assert.ok(scroll <= width + 2, name + ' overflowed ' + width + ' by ' + (scroll - width))
}
try {
  await mkdir('.local', { recursive: true })
  await go()
  assert.deepEqual(await checks(), [7, 2, 2, 1])
  assert.equal(await loc('tbody tr').count(), 12)
  await capture('start')
  await a11y('checklist')
  await click('Keep 2')
  assert.deepEqual(await checks(), [8, 2, 1, 1])
  await click('Undo')
  assert.deepEqual(await checks(), [7, 2, 2, 1])
  await click('Redo')
  assert.deepEqual(await checks(), [8, 2, 1, 1])
  await click('ST-103 · Spec sheet · Missing')
  await click('Link existing')
  await dialog().getByText('Inbox/Arc kettle.pdf', { exact: true }).click()
  await inDialog('Confirm assignment')
  await quiet()
  assert.deepEqual(await checks(), [9, 1, 1, 1])
  await click('ST-105 · Cover · Invalid')
  await loc('.inspector').getByText('Image is too small').waitFor()
  await loc('.inspector').getByRole('button', { name: 'Ignore', exact: true }).click()
  await click('Link existing')
  await dialog().getByText('Inbox/Pebble clock large.jpg', { exact: true }).click()
  await inDialog('Confirm assignment')
  await quiet()
  assert.deepEqual(await checks(), [10, 1, 1, 0])
  await click('Follow-ups')
  assert.equal(await loc('.request-card').count(), 2)
  await capture('requests')
  await a11y('messages')
  const messages = await download(() => click('Save messages'))
  assert.match(messages.body.toString(), /ST-108/)
  assert.doesNotMatch(messages.body.toString(), /ST-101/)
  await click('Delivery')
  await capture('delivery')
  await a11y('delivery')
  const issuesFile = await download(() => click('Issues CSV'))
  const excel = await download(() => click('Excel report'))
  await writeFile('.local/report.xlsx', excel.body)
  assert.match(strFromU8(unzipSync(excel.body)['xl/workbook.xml']), /Follow-ups/)
  await quiet()
  assert.match(issuesFile.body.toString(), /ST-110/)
  const manifest = await download(() => click('File manifest CSV'))
  assert.match(manifest.body.toString(), /ST-101_cover_02.jpg/)
  const zip = await download(() => click('Download ZIP'))
  const packed = unzipSync(zip.body)
  assert.equal(Object.keys(packed).length, 30)
  assert.ok(!Object.keys(packed).some((p) => p.startsWith('ST-108/') || p.startsWith('ST-110/')))
  assert.ok(Object.keys(packed).some((p) => p.startsWith('ST-103/') && p.endsWith('.pdf')))
  await click('Save project')
  const projectFile = await download(() => dialog().locator('.save-options button').first().click())
  assert.ok(projectFile.name.endsWith('.rowparcel.json'))
  assert.equal(JSON.parse(projectFile.body).baseline.fileIds.length, 39)
  await click('Save project')
  const backup = await download(() => dialog().locator('.save-options button').last().click())
  await quiet()
  const session = await restore(backup.body)
  assert.equal(session.files.length, 39)
  assert.equal(evaluate(session).counts.ready, 10)
  await writeFile('.local/session.rowparcel.zip', backup.body)
  const command = [
    resolve('dist/rowparcel.mjs'),
    'check',
    '--project',
    '.local/session.rowparcel.zip',
    '--json',
  ]
  try {
    execFileSync(process.execPath, command, { stdio: 'pipe' })
    assert.fail('CLI should report two unresolved rows.')
  } catch (e) {
    assert.equal(e.status, 1, String(e.stderr))
    const summary = JSON.parse(e.stdout)
    assert.equal(summary.ready, 10)
    assert.equal(summary.deliverable, 30)
  }
  await click('Open project')
  await dialog().locator('input[type=file]').setInputFiles(file(backup.name, backup.body))
  await quiet()
  assert.deepEqual(await checks(), [10, 1, 1, 0])
  assert.equal(await loc('.sample').count(), 0)
  console.log(
    'Passed: offline sample, conflicts, overrides, reports, ZIP, backup and browser-to-CLI replay',
  )
  await click('New project')
  await inDialog('Paste a list')
  await dialog().locator('textarea').fill('编号,名称,负责人\n001,Station,Sue\n001,Rain,Dai')
  await inDialog('Preview list')
  await inDialog('Create project')
  await dialog()
    .getByText(/Duplicate ID/)
    .waitFor()
  await inDialog('Change list')
  await dialog().locator('textarea').fill('编号,名称,负责人\n001,Station,Sue\n010,Rain,Dai')
  await inDialog('Preview list')
  await dialog().locator('input[maxlength="120"]').fill('Test project')
  await capture('import')
  await a11y('map')
  await inDialog('Create project')
  const input = zipSync({
    'nested/001.txt': strToU8('hello'),
    '010.txt': strToU8('two'),
    'ignored/.private': strToU8('skip'),
  })
  await applyFiles(input)
  assert.deepEqual(await checks(), [2, 0, 0, 0])
  await click('Add files')
  await applyFiles(input)
  assert.deepEqual(await checks(), [2, 0, 0, 0])
  await click('Add files')
  await applyFiles(zipSync({ 'nested/001.txt': strToU8('world') }))
  assert.deepEqual(await checks(), [1, 0, 1, 0])
  await assertNoOverflow()
  await click('Rules')
  await click('Edit rules')
  await a11y('edit rules')
  await page.getByLabel('Max files', { exact: true }).fill('2')
  await click('Apply rules')
  await click('Checklist')
  assert.deepEqual(await checks(), [2, 0, 0, 0])
  await click('Rules')
  await click('Edit rules')
  await page.getByLabel('Max size (bytes)', { exact: true }).fill('4')
  await click('Apply rules')
  await click('Checklist')
  assert.deepEqual(await checks(), [1, 0, 0, 1])
  await page.keyboard.press('Control+z')
  assert.deepEqual(await checks(), [2, 0, 0, 0])
  await click('Save project')
  const json = await download(() => dialog().locator('.save-options button').first().click())
  await click('Open project')
  await dialog().locator('input[type=file]').setInputFiles(file('test.rowparcel.json', json.body))
  await dialog().getByText('Check files').waitFor()
  await applyFiles(input)
  assert.deepEqual(await checks(), [2, 0, 0, 0])
  assert.match(await loc('.changes').innerText(), /1 absent/)
  await click('Export')
  const delivery = unzipSync((await download(() => click('Download ZIP'))).body)
  assert.deepEqual(
    Object.values(delivery).map((bytes) => strFromU8(bytes)),
    ['hello', 'two'],
  )
  console.log(
    'Passed: paste, duplicate validation, archive import, version conflicts, rules, undo and rescan',
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await go('zh')
  await assertNoOverflow()
  await capture('mobile')
  await a11y('mobile')
  await click('ST-101 · 主图 · 待确认')
  await assertNoOverflow()
  await capture('mobile-review')
  await inDialog('保留版本 1')
  await inDialog('关闭')
  assert.deepEqual(await checks(), [8, 2, 1, 1])
  await click('EN')
  await click('Open menu')
  await loc('nav .nav-item').nth(1).click()
  await assertNoOverflow()
  assert.equal(await loc('.file-row:not(.file-head)').count(), 3)
  await capture('mobile-inbox')
  await a11y('file inbox')
  await click('Open menu')
  await click('Save project')
  await download(() => dialog().locator('.save-options button').first().click())
  await quiet()
  console.log('Passed: mobile checklist, Chinese conflict resolution, navigation and file inbox')
  await page.setViewportSize({ width: 1366, height: 768 })
  await go()
  await click('New project')
  await dialog()
    .locator('input[type="file"]')
    .first()
    .setInputFiles(file('catalog.xlsx', excel.body))
  await dialog().getByLabel('Requirement template').selectOption('catalog')
  await inDialog('Create project')
  const fixture = await mkdtemp(resolve('.local', 'browser-input-'))
  try {
    for (const source of session.files) {
      const target = resolve(fixture, source.path)
      assert.equal(dirname(dirname(target)), fixture)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, new Uint8Array(await source.blob.arrayBuffer()))
    }
    await dialog().locator('input[webkitdirectory]').setInputFiles(fixture)
    await inDialog('Check files')
    await quiet()
    assert.deepEqual(await checks(), [7, 2, 2, 1])
    await click('ST-101 · Cover · Review')
    await click('Keep 1')
    for (const [id, rule, original] of [
      ['103', 'Spec sheet', 'Arc kettle.pdf'],
      ['105', 'Cover', 'Pebble clock large.jpg'],
      ['108', 'Details', 'Dune mug closeup.jpg'],
    ]) {
      await click('ST-' + id + ' · ' + rule + ' · ' + (id === '105' ? 'Invalid' : 'Missing'))
      if (id === '105')
        await loc('.inspector').getByRole('button', { name: 'Ignore', exact: true }).click()
      await click('Link existing')
      await dialog()
        .getByText('Inbox/' + original, { exact: true })
        .click()
      await inDialog('Confirm assignment')
      await quiet()
    }
    await click('ST-110 · Spec sheet · Review')
    await click('Keep 2')
    assert.deepEqual(await checks(), [12, 0, 0, 0])
    await click('Export')
    const originals = new Map(
      await Promise.all(
        session.files.map(async (item) => [item.path, Buffer.from(await item.blob.arrayBuffer())]),
      ),
    )
    const complete = unzipSync((await download(() => click('Download ZIP'))).body)
    assert.equal(Object.keys(complete).length, 36)
    assert.deepEqual(
      Buffer.from(complete['ST-101/ST-101_Cover_01.jpg']),
      originals.get('Photos/ST-101_cover_01.jpg'),
    )
    assert.deepEqual(
      Buffer.from(complete['ST-110/ST-110_Spec sheet_01.pdf']),
      originals.get('Sheets/ST-110_spec_v2.pdf'),
    )
    for (const bytes of Object.values(complete))
      assert.ok([...originals.values()].some((input) => input.equals(bytes)))
  } finally {
    assert.equal(dirname(fixture), resolve('.local'))
    assert.match(basename(fixture), /^browser-input-[a-zA-Z0-9]+$/)
    await rm(fixture, { recursive: true, force: true })
  }
  console.log(
    'Passed: Excel input, recursive folder picker, 12 completed rows and 36 byte-identical exported files',
  )
  assert.deepEqual(errors, [])
  assert.deepEqual(requests, [])
  if (issues.length) {
    await writeFile('.local/axe.json', JSON.stringify(issues, null, 2))
    console.error(JSON.stringify(issues).slice(0, 3200))
    throw new Error('Accessibility failures. Details in .local/axe.json')
  }
  console.log('Passed: zero external requests, no JavaScript errors, accessibility scans clean')
} catch (error) {
  console.error((await loc('body').innerText()).slice(-1200), errors)
  await page.screenshot({ path: '.local/ui-failure.png' })
  throw error
} finally {
  await browser.close()
}

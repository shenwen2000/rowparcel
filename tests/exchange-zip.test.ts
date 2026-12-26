import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import {
  checkAttachment,
  checkSheet,
  packReply,
  replyBytesLimit,
  replyFileLimit,
  replyFormat,
  safeReplyName,
} from '../src/exchange/pack.ts'
import { acceptReply, reviewReply } from '../src/exchange/receive.ts'
import { groupNeeds, makeSheet, slotLimit } from '../src/exchange/sheets.ts'
import type { RequestSheet, RequestSlot } from '../src/exchange/types.ts'
import { unpackReply } from '../src/exchange/unpack.ts'
import { evaluate, type Project } from '../src/project.ts'
import { template } from '../src/templates.ts'

const token = 'a'.repeat(64)
const slot: RequestSlot = {
  token,
  entryId: '0007',
  ruleId: 'notes',
  label: 'Private label',
  name: 'Private name',
  count: 2,
  replacing: 3,
  extensions: ['txt'],
}
const sheet: RequestSheet = { version: 1, owner: 'Private owner', lang: 'en', slots: [slot] }
const text = (value = 'original', name = '说明.txt') => new File([value], name)
const send = (files: File[], form = sheet) => packReply(form, new Map([[token, files]]))

test('real project → request → partial return → recipient review → explicit acceptance', async () => {
  const project: Project = {
    batchId: 'local-only-batch-id',
    title: 'Private catalog',
    entries: ['0001', '0002'].map((id) => ({
      id,
      name: 'Item ' + id,
      owner: '林',
      aliases: ['私人别名'],
    })),
    recipe: template('single', 'zh'),
    decisions: [],
    files: [],
  }
  const before = evaluate(project)
  const form = await makeSheet(project.batchId!, groupNeeds(before).get('林')!, 'zh')
  const parsed = checkSheet(JSON.parse(JSON.stringify(form)))
  const selected = parsed.slots[1]
  const archive = await packReply(parsed, new Map([[selected.token, [text()]]]))
  const payload = await unpackReply(new Blob([archive]), 'zh')
  assert.equal(payload.length, 1)
  assert.equal(payload[0].entryId, '0002')
  assert.equal(await payload[0].blob.text(), 'original')
  const reviewed = await reviewReply(project, before, payload, 'zh')
  assert.equal(project.files.length, 0)
  assert.deepEqual([...reviewed.suggested], [0])
  const accepted = acceptReply(project, reviewed, reviewed.suggested)
  assert.equal(accepted.files.length, 1)
  assert.deepEqual(
    evaluate(accepted).rows.map((row) => row.status),
    ['missing', 'ready'],
  )
  const differentBatch = { ...project, batchId: 'other-batch' }
  await assert.rejects(reviewReply(differentBatch, before, payload, 'en'))
})

test('ZIP stores original bytes, distinguishes same names and exposes only selected public IDs', async () => {
  const extra = { ...slot, entryId: 'Private omitted ID', token: 'c'.repeat(64) }
  const next = { ...slot, entryId: 'A/10', token: 'b'.repeat(64) }
  const form = { ...sheet, slots: [slot, extra, next] }
  const one = text('first')
  Object.defineProperty(one, 'webkitRelativePath', { value: 'Private path/说明.txt' })
  const attachments = new Map([
    [next.token, [text('third', 'Report.TXT')]],
    [token, [one, text('second')]],
    [extra.token, []],
  ])
  const archive = await packReply(form, attachments)
  assert.deepEqual(archive, await packReply(form, attachments))
  const methods = new Set<number>()
  const files = unzipSync(archive, {
    filter(entry) {
      methods.add(entry.compression)
      return true
    },
  })
  assert.deepEqual([...methods], [0])
  assert.deepEqual(Object.keys(files), [
    'rowparcel-return.json',
    'files/0001/说明.txt',
    'files/0002/说明.txt',
    'files/0003/Report.TXT',
  ])
  const manifest = strFromU8(files['rowparcel-return.json'])
  assert.ok(!manifest.includes('Private'))
  assert.ok(!manifest.includes(extra.token))
  assert.deepEqual(JSON.parse(manifest), {
    kind: 'rowparcel-return',
    version: 1,
    files: [
      { token, entryId: '0007', ruleId: 'notes', path: 'files/0001/说明.txt' },
      { token, entryId: '0007', ruleId: 'notes', path: 'files/0002/说明.txt' },
      { token: next.token, entryId: 'A/10', ruleId: 'notes', path: 'files/0003/Report.TXT' },
    ],
  })
  const items = await unpackReply(new Blob([archive]), 'en')
  assert.deepEqual(
    items.map((item) => item.name),
    ['说明.txt', '说明.txt', 'Report.TXT'],
  )
  assert.deepEqual(await Promise.all(items.map((item) => item.blob.text())), [
    'first',
    'second',
    'third',
  ])
})

test('checkSheet validates slot shape, token uniqueness and the same size bounds as makeSheet', () => {
  assert.equal(checkSheet(sheet), sheet) // More originals can be invalid than need replacing.
  for (const value of [
    null,
    [],
    {},
    { ...sheet, version: 2 },
    { ...sheet, lang: 'fr' },
    { ...sheet, owner: 1 },
    { ...sheet, slots: [] },
    { ...sheet, slots: [slot, slot] },
    { ...sheet, slots: Array(slotLimit + 1).fill(slot) },
    { ...sheet, slots: [{ ...slot, label: 'a'.repeat(2_000_000) }] },
  ])
    assert.throws(() => checkSheet(value), /request form/)
  for (const invalid of [
    { token: 'a'.repeat(63) },
    { token: 'A'.repeat(64) },
    { entryId: ' ' },
    { ruleId: 42 },
    { count: 0 },
    { count: 1.5 },
    { replacing: -1 },
    { extensions: null },
    { extensions: ['../jpg'] },
    { minWidth: '300' },
    { minHeight: -1 },
    { maxBytes: Number.MAX_SAFE_INTEGER + 1 },
    { sourcePath: 'private' },
    { name: false },
    { label: '' },
  ])
    assert.throws(() => checkSheet({ ...sheet, slots: [{ ...slot, ...invalid }] }), /request form/)
  assert.throws(() => checkSheet({ ...sheet, lang: 'zh', slots: null }), /补件单/)
})

test('checkAttachment reads the header only and uses the same format, dimensions and size rules', async () => {
  class HeadOnly extends File {
    override async arrayBuffer(): Promise<ArrayBuffer> {
      throw new Error('full body read')
    }
  }
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  )
  const png = new HeadOnly([pixel], '头像.PNG')
  const photo = { ...slot, extensions: ['png'], minWidth: 1, minHeight: 1 }
  assert.deepEqual(await checkAttachment(photo, png), [])
  assert.deepEqual(await checkAttachment({ ...photo, minWidth: 2, maxBytes: 1 }, png), [
    'size',
    'resolution',
  ])
  assert.deepEqual(await checkAttachment(photo, text('fake', 'fake.png')), [
    'signature',
    'dimensions',
  ])
  assert.deepEqual(await checkAttachment(slot, png), ['extension'])
  assert.deepEqual(await checkAttachment(slot, text('')), ['empty'])
})

test('safe leaf names are unchanged. Hidden, reserved and unsafe names are refused in both languages', async () => {
  for (const name of ['照片 1.png', 'a'.repeat(255), 'my.report.v2.txt', '明信片😀.jpg']) {
    assert.equal(safeReplyName(name), true)
  }
  for (const name of [
    '',
    ' a.txt',
    'a.txt ',
    'a.',
    'a\u0000.txt',
    'a\u202e.txt',
    '../a.txt',
    '/a.txt',
    'c:\\private\\a.txt',
    'a/b.txt',
    'a／b.txt',
    'a∕b.txt',
    '.env',
    '．env',
    '~$a.xlsx',
    '__MACOSX',
    'Thumbs.db',
    'desktop.ini',
    'con.txt',
    'ＡＵＸ.jpg',
    'LPT1',
    '汉'.repeat(86),
  ]) {
    assert.equal(safeReplyName(name), false, name)
    await assert.rejects(send([text('test', name)]), /filename/)
  }
  await assert.rejects(send([text('hidden', '.secret')], { ...sheet, lang: 'zh' }), /文件名/)
})

test('packReply preflights totals, unknown slots, empty files and per-slot quantities', async () => {
  await assert.rejects(packReply(sheet, new Map()), /at least one/)
  await assert.rejects(packReply(sheet, new Map([['x', [text()]]])), /match/)
  await assert.rejects(send([text('')]), /Empty/)
  await assert.rejects(send([text(), text(), text()]), /Too many/)
  const large = { ...sheet, slots: [{ ...slot, count: replyFileLimit + 1 }] }
  await assert.rejects(send(Array(replyFileLimit + 1).fill(text()), large), /2,000/)
  const oversized = text()
  Object.defineProperty(oversized, 'size', { value: replyBytesLimit })
  await assert.rejects(send([oversized, text()]), /128 MiB/)
  await assert.rejects(send([], { ...sheet, lang: 'zh' }), /至少/)
  await assert.rejects(send([text('bad', 'wrong.md')], { ...sheet, lang: 'zh' }), /扩展名/)
  const heavy = { ...sheet, slots: [{ ...slot, count: 1100, entryId: 'x'.repeat(4096) }] }
  await assert.rejects(send(Array(1100).fill(text()), heavy), /too large/)
})

test('packReply rechecks the actual bytes, not just a preview, and does not leak read errors', async () => {
  class Changed extends File {
    override async arrayBuffer() {
      return new ArrayBuffer(8)
    }
  }
  const pdf = new Changed(['%PDF-1.4'], 'id.pdf')
  const request = { ...slot, extensions: ['pdf'] }
  assert.deepEqual(await checkAttachment(request, pdf), [])
  await assert.rejects(send([pdf], { ...sheet, slots: [request] }), /contents/)
  await assert.rejects(send([new Changed(['short'], 'name.txt')]), /changed/)
  class Unreadable extends File {
    override async arrayBuffer(): Promise<ArrayBuffer> {
      throw new Error('secret local path')
    }
  }
  await assert.rejects(
    send([new Unreadable(['x'], 'name.txt')]),
    (error: Error) => error.message.startsWith('Cannot read') && !error.message.includes('secret'),
  )
})

const path = 'files/0001/report.txt'
const file = { token, entryId: '0007', ruleId: 'notes', path }
const meta = { kind: 'rowparcel-return', version: 1, files: [file] }
const data = strToU8('content')
function custom(manifest: unknown, entries: Record<string, Uint8Array> = { [path]: data }) {
  return new Blob([
    zipSync({
      'rowparcel-return.json':
        manifest instanceof Uint8Array ? manifest : strToU8(JSON.stringify(manifest)),
      ...entries,
    }),
  ])
}

test('unpackReply diagnoses the wrong ZIP and enforces encoded and expanded size limits', async () => {
  await assert.rejects(
    unpackReply(new Blob([zipSync({ 'project.json': data })]), 'en'),
    /project backup/,
  )
  await assert.rejects(
    unpackReply(new Blob([zipSync({ 'delivery/file.txt': data })]), 'zh'),
    /缺少回传清单/,
  )
  await assert.rejects(unpackReply(new Blob(['bad']), 'en'), /return ZIP/)
  const huge = new Blob(['tiny'])
  Object.defineProperty(huge, 'size', { value: replyFormat.archiveLimit + 1 })
  await assert.rejects(unpackReply(huge, 'zh'), /136 MiB/)
  await assert.rejects(
    unpackReply(custom(new Uint8Array(replyFormat.manifestLimit + 1)), 'en'),
    /manifest/,
  )
  const bytes = zipSync({ [path]: data })
  const view = new DataView(bytes.buffer)
  const directory = view.getUint32(bytes.length - 6, true)
  view.setUint32(directory + 24, replyBytesLimit + 1, true)
  view.setUint32(22, replyBytesLimit + 1, true)
  await assert.rejects(unpackReply(new Blob([bytes]), 'en'), /Cannot read/)
})

test('unpackReply rejects malformed, unknown or excess metadata and invalid token/ID types', async () => {
  for (const value of [
    null,
    {},
    [],
    Uint8Array.of(255),
    strToU8('{bad'),
    new Uint8Array(),
    { ...meta, kind: 'rowparcel' },
    { ...meta, version: '1' },
    { ...meta, version: 2 },
    { ...meta, files: [] },
    { ...meta, files: Array(replyFileLimit + 1).fill(file) },
    { ...meta, extra: 'private' },
  ])
    await assert.rejects(unpackReply(custom(value), 'en'), /manifest/)
  for (const invalid of [
    { token: 'a'.repeat(65) },
    { token: 'G'.repeat(64) },
    { token: 42 },
    { entryId: null },
    { entryId: '' },
    { ruleId: '  ' },
    { path: 123 },
    { name: '../other.txt' },
  ])
    await assert.rejects(
      unpackReply(custom({ ...meta, files: [{ ...file, ...invalid }] }), 'zh'),
      /回传清单/,
    )
})

test('unpackReply requires one nonempty file per manifest reference and no unlisted entries', async () => {
  const other = 'files/0002/next.txt'
  assert.equal((await unpackReply(custom(meta), 'en'))[0].name, 'report.txt')
  for (const input of [
    custom(meta, {}),
    custom(meta, { [path]: new Uint8Array() }),
    custom(meta, { [other]: data }),
    custom(meta, { [path]: data, 'notes.txt': data }),
    custom(meta, { [path]: data, '.hidden/': new Uint8Array() }),
    custom({ ...meta, files: [file, file] }, { [path]: data, [other]: data }),
    custom(
      { ...meta, files: [file, { ...file, path: other, entryId: 'other' }] },
      { [path]: data, [other]: data },
    ),
  ])
    await assert.rejects(unpackReply(input, 'en'))
  for (const bad of [
    '../a',
    'files/0001/.hidden',
    'files/0001/desktop.ini',
    'files/0001/dir/doc',
    'files/0001/CON.txt',
    'files/0001\\doc.txt',
    'files/0001/..',
    'files/0001/．secret',
    '.x/doc',
  ]) {
    const input = custom({ ...meta, files: [{ ...file, path: bad }] }, { [bad]: data })
    await assert.rejects(unpackReply(input, 'zh'), /回传/)
  }
})

test('2,000 attachments can round-trip. Content deduplication is left to recipient review', async () => {
  const form = { ...sheet, slots: [{ ...slot, count: replyFileLimit }] }
  const zip = await send(Array(replyFileLimit).fill(text('x')), form)
  const reply = await unpackReply(new Blob([zip]), 'en')
  assert.equal(reply.length, replyFileLimit)
  assert.equal(await reply.at(-1)!.blob.text(), 'x')
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync, zipSync } from 'fflate'
import { inspect, imageType } from '../src/io/inspect.ts'
import {
  cleanPath,
  identify,
  loader,
  material,
  mergeFiles,
  scan,
  unpack,
  visiblePath,
} from '../src/io/files.ts'
import {
  backup,
  compare,
  deserialize,
  evaluate,
  repeatedContent,
  restore,
  serialize,
  takeSnapshot,
  updateDecisions,
  type Project,
} from '../src/project.ts'
import { template, templateNames } from '../src/templates.ts'
import { checkRecipe } from '../src/engine/index.ts'
import { packDelivery } from '../src/io/delivery.ts'
import { sheet } from '../src/app/sample.ts'

const input = (path: string, bytes = path) => ({ path, blob: new Blob([bytes]) })
async function example(): Promise<Project> {
  const entries = ['001', '002', 'A10'].map((id) => ({ id, name: id, owner: '李', aliases: [] }))
  const files = await scan([
    input('001.txt'),
    input('002.txt'),
    input('002_draft.txt'),
    input('other.txt'),
  ])
  return {
    title: '目录',
    recipe: template('single', 'en'),
    entries,
    files,
    decisions: [
      { assetId: files[2].id, target: null },
      { assetId: files[3].id, target: { entryId: 'A10', ruleId: 'file' } },
    ],
  }
}

test('all five bilingual recipes pass their own schema', () => {
  for (const name of templateNames)
    for (const lang of ['zh', 'en'] as const) {
      const recipe = template(name, lang)
      assert.deepEqual(checkRecipe(recipe), recipe)
    }
})

test('duplicate content across IDs is reported without excluding legitimate shared documents', async () => {
  const project = await example()
  project.files = await scan([
    input('001.txt', 'identical'),
    input('002.txt', 'identical'),
    input('A10.txt', 'different'),
  ])
  const result = evaluate(project)
  assert.equal(result.counts.ready, 3)
  assert.deepEqual(
    repeatedContent(result).map((group) => group.map((m) => m.asset.path)),
    [['001.txt', '002.txt']],
  )
  project.decisions = [{ assetId: project.files[1].id, target: null }]
  assert.equal(repeatedContent(evaluate(project)).length, 0)
})

test('scan keeps true versions, skips byte-identical reimports and hidden system files', async () => {
  const sources = [
    input('deep/001.txt'),
    input('deep/001.txt'),
    input('deep/001.txt', 'replacement'),
    input('.git/HEAD'),
    input('a/.env'),
    input('a/__MACOSX/file'),
    input('~$Book.xlsx'),
  ]
  const files = await scan(sources)
  assert.equal(files.length, 2)
  assert.equal(mergeFiles(files, await scan(sources.slice(0, 1))).length, 2)
  assert.notEqual(files[0].id, files[1].id)
  assert.equal(visiblePath('s/Thumbs.db'), false)
  assert.equal(cleanPath('a\\b'), 'a/b')
  for (const path of ['', '../a', 'dir/./k', 'C:\\data', '/root', 'a//b', 'abc\x00.txt'])
    assert.throws(() => cleanPath(path))
})

test('fingerprint covers changes past the first block and honours cancellation', async () => {
  const full = new Uint8Array(4 * 1024 * 1024 + 129)
  const before = await identify(new Blob([full]))
  full[full.length - 1] = 1
  assert.notEqual((await identify(new Blob([full]))).key, before.key)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(scan([input('a')], { signal: controller.signal }), { name: 'AbortError' })
})

test('loading never accepts a same-size edit after scanning', async () => {
  const entry = await material(input('letter.txt', 'Oscar'))
  const read = loader([{ ...entry, blob: new Blob(['Oscar']) }])
  assert.equal(strFromU8(await read(entry)), 'Oscar')
  await assert.rejects(loader([{ ...entry, blob: new Blob(['Sarah']) }])(entry), /changed/)
  await assert.rejects(loader([])(entry), /unavailable/)
})

test('project JSON reattaches unchanged sources only and reports missing and recovered rows', async () => {
  const first = await example()
  const current = evaluate(first)
  assert.equal(current.counts.ready, 3)
  const saved = serialize(first)
  const second = deserialize(saved)
  assert.equal(second.files.length, 0)
  assert.equal(saved.includes('"blob"'), false)
  second.files = await scan([
    input('001.txt'),
    input('002.txt'),
    input('002_draft.txt', 'revised'),
    input('other.txt', 'new'),
  ])
  const edited = evaluate(second)
  assert.deepEqual(edited.counts, { ready: 1, review: 1, missing: 1, invalid: 0 })
  const diff = compare(second.baseline!, edited)
  assert.equal(diff.added.length, 2)
  assert.equal(diff.removed.length, 2)
  assert.deepEqual(diff.regressed, ['002', 'A10'])
  assert.deepEqual(compare(takeSnapshot(edited), current).resolved, ['002', 'A10'])
  assert.deepEqual(
    updateDecisions(
      first.decisions,
      [],
      first.decisions.map((d) => d.assetId),
    ),
    [],
  )
})

test('full backup restores identical content, assignments and delivery ZIP', async () => {
  const first = await example()
  const original = await backup(first)
  const second = await restore(original)
  assert.equal(serialize(first), serialize(second))
  assert.deepEqual(
    await packDelivery(evaluate(first), loader(first.files)),
    await packDelivery(evaluate(second), loader(second.files)),
  )
  const files = unzipSync(original)
  const tampered = { ...files, 'sources/0': new TextEncoder().encode('modified') }
  await assert.rejects(restore(zipSync(tampered)), /content/)
  await assert.rejects(restore(zipSync({ ...files, unexpected: new Uint8Array() })), /count/)
  await assert.rejects(restore(zipSync({ 'other.json': new Uint8Array() })), /project.json/)
})

test('unsafe or unknown project metadata fails before it reaches the workspace', async () => {
  const p = JSON.parse(serialize(await example()))
  assert.throws(() => deserialize('{}'))
  assert.throws(() => deserialize(JSON.stringify({ ...p, version: 2 })))
  assert.throws(
    () => deserialize(JSON.stringify({ ...p, decisions: [...p.decisions, ...p.decisions] })),
    /Duplicate/,
  )
  assert.throws(
    () =>
      deserialize(
        JSON.stringify({
          ...p,
          decisions: [
            { assetId: p.decisions[0].assetId, target: { entryId: 'absent', ruleId: 'file' } },
          ],
        }),
      ),
    /Unknown/,
  )
  p.baseline.fileIds[0] = '0'.repeat(64) + ':../private'
  assert.throws(() => deserialize(JSON.stringify(p)), /Invalid/)
})

test('valid ZIP imports remain byte-for-byte equal after delivery', async () => {
  const project = await example()
  const bytes = await packDelivery(evaluate(project), loader(project.files))
  const sources = await unpack(new Blob([bytes]))
  assert.equal(sources.length, 3)
  assert.deepEqual((await Promise.all(sources.map((s) => s.blob.text()))).sort(), [
    '001.txt',
    '002.txt',
    'other.txt',
  ])
  assert.ok(sources.every((s) => s.path.includes('/')))
})

test('image readers handle headers at nonzero offsets and reject unknown or excessive previews', async () => {
  const data = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
  const cases: [Uint8Array, string, number, number][] = [
    [data('GIF89a\x02\x00\x03\0\0\0\0'), 'gif', 2, 3],
    [data('\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x04\0\0\0\x02\0' + ' '.repeat(9)), 'png', 1024, 512],
    [data('\xff\xd8\xff\xe0\0\x04aa\xff\xc0\0\x08\x08\x01\x40\x02\x80\0'), 'jpeg', 640, 320],
    [data('RIFF----WEBPVP8X--------\x02\0\0\x03\0\0'), 'webp', 3, 4],
    [data('RIFF----WEBPVP8L----\x2f\x01\x40\0\0'), 'webp', 2, 2],
    [data('RIFF----WEBPVP8 -------\x9d\x01\x2a\x05\0\x09\0'), 'webp', 5, 9],
  ]
  for (const [bytes, format, width, height] of cases) {
    const padded = new Uint8Array([0, 0, ...bytes]).subarray(2)
    assert.deepEqual(inspect(padded), { format, width, height })
    for (let i = 0; i < bytes.length; i++) assert.doesNotThrow(() => inspect(bytes.slice(0, i)))
  }
  const base = { id: 'x', path: 'x.png', format: 'png', size: 13 }
  assert.equal(imageType({ ...base, width: 50000, height: 50000 }), undefined)
  assert.equal(imageType({ ...base, width: 500, height: 500 }), 'image/png')
  assert.equal(imageType({ ...base, format: 'svg', width: 5, height: 5 }), undefined)
  assert.deepEqual(inspect(data('<svg/>')), { format: 'unknown' })
  assert.deepEqual(inspect(new Uint8Array(await sheet('ST-101', 'Lamp').arrayBuffer())), {
    format: 'pdf',
  })
})

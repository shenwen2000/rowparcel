import assert from 'node:assert/strict'
import test from 'node:test'
import { unzipSync, zipSync } from 'fflate'
import { audit } from '../src/engine/index.ts'
import {
  DeliveryError,
  MAX_DELIVERY_BYTES,
  issuesCsv,
  manifestCsv,
  packDelivery,
  planDelivery,
  reminders,
} from '../src/io/delivery.ts'
import { loader, metadataOnly, scan, unpack } from '../src/io/files.ts'
import { parseDelimited } from '../src/io/table.ts'
import type { Asset, Entry, Rule } from '../src/model.ts'

const entry = (id: string, owner = '', name = '', aliases: string[] = []): Entry => ({
  id,
  owner,
  name,
  aliases,
})
const file = (path: string, fields: Partial<Asset> = {}): Asset => ({
  id: path,
  path,
  size: 3,
  ...fields,
})
const any: Rule = { id: 'any', name: 'File', min: 1, max: 1, extensions: [], keywords: [] }

function batch() {
  const cover = {
    ...any,
    id: 'cover',
    name: '主图',
    keywords: ['cover'],
    extensions: ['jpg', 'png'],
    minWidth: 600,
    minHeight: 400,
    maxBytes: 1024,
    max: 2,
  }
  const guide = { ...any, id: 'guide', name: 'Manual', keywords: ['doc'], extensions: ['pdf'] }
  const photo = (path: string) => file(path, { width: 600, height: 400 })
  return audit(
    [
      entry('A01', 'Sam', 'Ready'),
      entry('B02', 'Sam', 'Missing guide'),
      entry('C03', 'Sam', 'Bad cover'),
      entry('D04'),
      entry('E05', 'Lee', 'First', ['twin']),
      entry('F06', 'Alex', 'Second', ['twin']),
    ],
    [cover, guide],
    [
      photo('A01_cover_2.png'),
      photo('A01_cover_1.JPG'),
      file('handbook.PDF'),
      photo('B02_cover.jpg'),
      file('C03_doc.pdf'),
      file('private/C03_cover.jpg', { width: 320, height: 240, size: 1500, format: 'png' }),
      photo('D04_cover.png'),
      file('D04_doc_1.pdf'),
      file('D04_doc_2.pdf'),
      photo('twin_cover.png'),
      file('E05_doc.pdf'),
      file('F06_doc.pdf'),
      file('unknown.txt'),
      file('ignored.txt'),
    ],
    [
      { assetId: 'handbook.PDF', target: { entryId: 'A01', ruleId: 'guide' } },
      { assetId: 'ignored.txt', target: null },
    ],
  )
}

function records(csv: string) {
  assert.equal(csv[0], '\uFEFF')
  assert.ok(csv.endsWith('\r\n'))
  const { headers, records } = parseDelimited(csv)
  return records.map((row) => Object.fromEntries(headers.map((key, i) => [key, row[i]])))
}

test('ships whole ready rows only, in deterministic order with manual claims included', async () => {
  const result = batch()
  const snapshot = structuredClone(result)
  const plan = planDelivery(result)
  assert.deepEqual(
    plan.map((item) => item.path),
    ['A01/A01_主图_01.JPG', 'A01/A01_主图_02.png', 'A01/A01_Manual_01.PDF'],
  )
  const loaded: string[] = []
  const progress: number[][] = []
  const bytes = await packDelivery(
    result,
    async (asset) => {
      loaded.push(asset.path)
      return new Uint8Array([loaded.length, 0, 255])
    },
    (n, total) => progress.push([n, total]),
  )
  assert.deepEqual(loaded, ['A01_cover_1.JPG', 'A01_cover_2.png', 'handbook.PDF'])
  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ])
  const files = unzipSync(bytes)
  assert.deepEqual(
    Object.keys(files),
    plan.map((item) => item.path),
  )
  assert.deepEqual(bytes, zipSync(files, { level: 0, mtime: new Date(2000, 0, 1) }))
  for (const [i, item] of plan.entries()) {
    assert.deepEqual(files[item.path], new Uint8Array([i + 1, 0, 255]))
  }
  assert.deepEqual(result, snapshot)
  result.rows[0].cells[0].files.reverse()
  const again = await packDelivery(
    result,
    async (asset) => new Uint8Array([loaded.indexOf(asset.path) + 1, 0, 255]),
  )
  assert.deepEqual(again, bytes)
  result.rows[0].cells[0].files[0].failures.push('signature')
  assert.deepEqual(planDelivery(result), [])
})

test('real local sources round trip through the ZIP reader, including binary and extensionless files', async () => {
  const sources = [
    { path: 'in.box/R1', blob: new Blob(['文字和 emoji 🍜']) },
    { path: 'in.box/R1_2.bin', blob: new Blob([new Uint8Array([0, 80, 75, 3, 4, 255, 0])]) },
  ]
  const materials = await scan(sources)
  const result = audit([entry('R1')], [{ ...any, max: 2 }], materials.map(metadataOnly))
  const zip = await packDelivery(result, loader(materials))
  const restored = await unpack(new Blob([zip]))
  assert.deepEqual(
    restored.map((item) => item.path),
    ['R1/R1_File_01', 'R1/R1_File_02.bin'],
  )
  for (const [i, item] of restored.entries()) {
    assert.deepEqual(await item.blob.arrayBuffer(), await sources[i].blob.arrayBuffer())
  }
})

test('unsafe, reserved, truncated, and case-colliding names cannot escape or overwrite a path', async () => {
  const ids = [
    'A/B',
    'a:b',
    'A_B-2',
    'A?b',
    'CON.txt',
    'LPT²',
    'nul',
    'CONIN$',
    '__MACOSX',
    '~$hidden',
    '..',
    '../..\\temp',
    'C:\\tmp\\out',
    'Ｘ／．．／Ｙ',
    'a\u202eb',
    'x\u0000y',
    '🚲'.repeat(40) + '1',
    '🚲'.repeat(40) + '2',
  ]
  const rules = ['Front/View', 'front?view', '😀'.repeat(40)].map((name, i) => ({
    ...any,
    id: String(i),
    name,
  }))
  const assignments = ids.flatMap((entryId) => rules.map((rule) => ({ entryId, ruleId: rule.id })))
  const inputs = assignments.map((_, i) => file(i + (i % 2 ? '.jpg' : '.JPG'), { size: 1 }))
  const result = audit(
    ids.map((id) => entry(id)),
    rules,
    inputs,
    assignments.map((target, i) => ({ target, assetId: inputs[i].id })),
  )
  const plan = planDelivery(result)
  const paths = plan.map((item) => item.path.normalize('NFKC').toUpperCase())
  assert.equal(new Set(paths).size, assignments.length)
  assert.equal(new Set(paths.map((path) => path.split('/')[0])).size, ids.length)
  for (const path of paths) {
    assert.equal(path.split('/').length, 2)
    assert.doesNotMatch(path, /\\|\.\.|[:<>|?*"\p{Cc}\p{Cf}\p{Cs}]/u)
    for (const part of path.split('/')) {
      assert.doesNotMatch(part, /^(?:CON|LPT2|NUL|CONIN\$)(?:\.|$)|[. ]$/)
      assert.ok(part && Buffer.byteLength(part) <= 255)
    }
  }
  const zip = await packDelivery(result, async (asset) => new Uint8Array([parseInt(asset.id)]))
  const restored = await unpack(new Blob([zip]))
  assert.equal(restored.length, inputs.length)
  for (const [i, { path, blob }] of restored.entries()) {
    assert.equal(path, plan[i].path)
    assert.deepEqual([...(await blob.bytes())], [i])
  }
})

test('rejects empty or oversized exports before reading and stops if a file changed', async () => {
  const nothing = async (): Promise<Uint8Array> => assert.fail('unexpected file read')
  const optional = audit([entry('R1')], [{ ...any, min: 0 }], [])
  await assert.rejects(packDelivery(optional, nothing), { code: 'empty' })
  const tooBig = audit([entry('R1')], [any], [file('R1', { size: MAX_DELIVERY_BYTES })])
  await assert.rejects(packDelivery(tooBig, nothing), (error) => {
    assert.ok(error instanceof DeliveryError)
    assert.equal(error.code, 'limit')
    assert.match(error.localized('zh'), /256 MiB/)
    return true
  })
  const result = batch()
  await assert.rejects(
    packDelivery(result, async () => new Uint8Array(2)),
    { code: 'changed', path: 'A01_cover_1.JPG' },
  )
  await assert.rejects(
    packDelivery(result, async () => {
      throw new Error('unavailable')
    }),
    /unavailable/,
  )
})

test('the manifest maps every input to its exact ZIP destination or an exclusion reason', () => {
  const result = batch()
  const manifest = records(manifestCsv(result, 'en'))
  assert.equal(manifest.length, result.matches.length)
  const plan = new Map(planDelivery(result).map(({ asset, path }) => [asset.path, path]))
  const byPath = new Map(manifest.map((line) => [line['Original path'], line]))
  for (const { asset } of result.matches) {
    const row = byPath.get(asset.path)!
    assert.equal(row['ZIP path'], plan.get(asset.path) ?? '')
    assert.equal(Boolean(row['Exclusion reason']), !plan.has(asset.path))
  }
  assert.equal(byPath.get('handbook.PDF')!.Match, 'Manual')
  assert.match(byPath.get('B02_cover.jpg')!['Exclusion reason'], /Manual \(Missing\)/)
  assert.match(byPath.get('twin_cover.png')!['Exclusion reason'], /E05.*F06/)
  assert.equal(byPath.get('ignored.txt')!.Match, 'Ignored')
  assert.match(manifestCsv(result, 'zh'), /整行暂缓交付/)
})

test('same-path file versions have stable names and remain distinguishable in the manifest', () => {
  const result = audit(
    [entry('A/B'), entry('A:B')],
    [{ ...any, min: 0, max: 2 }],
    [file('shared.txt', { id: 'version2' }), file('shared.txt', { id: 'version1' })],
    ['version2', 'version1'].map((assetId) => ({
      assetId,
      target: { entryId: 'A:B', ruleId: 'any' },
    })),
  )
  assert.deepEqual(
    planDelivery(result).map((item) => [item.asset.id, item.path]),
    [
      ['version1', 'A_B/A_B_File_01.txt'],
      ['version2', 'A_B/A_B_File_02.txt'],
    ],
  )
  const rows = records(manifestCsv(result, 'en'))
  assert.deepEqual(
    rows.map((row) => [row['File ID'], row['ZIP path']]),
    [
      ['version2', 'A_B/A_B_File_02.txt'],
      ['version1', 'A_B/A_B_File_01.txt'],
    ],
  )
  assert.deepEqual(reminders(result, 'zh'), [])
  assert.equal(issuesCsv(result, 'zh').split('\r\n').length, 2)
})

test('issue reports and owner-specific reminders cover missing, ambiguous, excess and invalid files', () => {
  const result = batch()
  const issues = records(issuesCsv(result, 'en'))
  assert.deepEqual(
    issues.map((row) => row.Issue),
    [
      'Missing',
      'Invalid file',
      'Too many files',
      'Ambiguous match',
      'Ambiguous match',
      'Unmatched',
    ],
  )
  assert.equal(issues[5]['Original path'], 'unknown.txt')
  for (const term of ['size', 'resolution', '320 × 240', 'extension', '600 × 400', '1 KiB']) {
    assert.ok(issues[1].Action.includes(term))
  }
  assert.match(issues[2]['Original path'], /D04_doc_1.pdf.*D04_doc_2.pdf/)
  assert.doesNotMatch(issuesCsv(result, 'zh'), /ignored.txt|A01/)
  const notes = reminders(result, 'zh')
  assert.deepEqual(
    notes.map((note) => note.owner),
    ['Sam', '未指定负责人', 'Lee', 'Alex'],
  )
  assert.match(notes[0].text, /B02.*\n.*还缺 1 份/)
  assert.match(notes[0].text, /C03.*\n.*分辨率不足.*C03_cover.jpg/)
  assert.doesNotMatch(notes[0].text, /private|D04|A01|unknown|ignored/)
  assert.match(notes[1].text, /D04_doc_1.pdf.*D04_doc_2.pdf/)
  assert.match(notes[2].text, /E05.*\n.*内部核对/)
  assert.doesNotMatch(notes[2].text, /Alex|F06|twin_cover/)
  assert.doesNotMatch(notes[3].text, /Lee|E05|twin_cover/)
  assert.match(issues[3]['Original path'], /twin_cover\.png/)
  assert.match(reminders(result, 'en')[0].text, /^Hi Sam,.*\n\n• B02/)
})

test('CSV protects every untrusted field against formulas while preserving quotes and line breaks', () => {
  const row = entry('=1+1', '+Pat', '-A, "quoted"\nsecond line')
  const rule = { ...any, name: '@item' }
  const paths = ['\t=cmd.txt', ' \u200b＝1.csv', '＋1.png', '-1.png', '@test.doc', 'ok,"new"\nline']
  const result = audit(
    [row],
    [rule],
    paths.map((path) => file(path, { size: 0 })),
    [{ assetId: paths[0], target: { entryId: row.id, ruleId: rule.id } }],
  )
  for (const report of [issuesCsv, manifestCsv]) {
    const lines = records(report(result, 'en'))
    assert.equal(lines.length, paths.length)
    assert.equal(lines[0].ID, "'" + row.id)
    assert.equal(lines[0].Owner, "'" + row.owner)
    assert.equal(lines[0].Name, "'" + row.name)
    assert.equal(lines[0].Requirement, "'" + rule.name)
    assert.deepEqual(
      lines.map((line) => line['Original path']),
      paths.map((path, i) => (i === paths.length - 1 ? path : "'" + path)),
    )
  }
})

test('one cell reports both an invalid replacement and the remaining missing quantity', () => {
  const rule = { ...any, min: 3, max: 4, extensions: ['png'], minWidth: 720 }
  const result = audit([entry('A')], [rule], [file('A.jpg', { size: 0, format: 'unknown' })])
  const rows = records(issuesCsv(result, 'zh'))
  assert.equal(rows.length, 2)
  assert.match(rows[0].处理建议, /还缺 2 份.*PNG.*宽度 ≥ 720 px/)
  for (const term of ['文件为空', '扩展名不符合要求', '无法读取图片尺寸', '文件内容与扩展名不符']) {
    assert.ok(rows[1].处理建议.includes(term))
  }
  const [note] = reminders(result, 'en')
  assert.equal(note.owner, 'Unassigned')
  assert.match(note.text, /send 2 more files/)
  assert.match(note.text, /replace this file/)
})

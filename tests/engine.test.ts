import assert from 'node:assert/strict'
import test from 'node:test'
import { audit, checkEntries, checkRecipe, validate } from '../src/engine/index.ts'
import type { Asset, Entry, Recipe, Rule } from '../src/model.ts'

const entry = (id: string, ...aliases: string[]): Entry => ({ id, name: '', owner: '', aliases })
const file = (path: string, extra: Partial<Asset> = {}): Asset => ({
  id: path,
  path,
  size: 1,
  ...extra,
})
const rule = (id: string, extra: Partial<Rule> = {}): Rule => ({
  id,
  name: id,
  keywords: [],
  extensions: [],
  min: 1,
  max: 1,
  ...extra,
})
const cover = rule('cover', { keywords: ['cover', '主图'], extensions: ['jpg', 'png'] })
const manual = rule('manual', { keywords: ['manual', '说明书'], extensions: ['pdf'] })
const any = rule('any')
const recipe: Recipe = { version: 1, name: 'Catalog', rules: [cover, manual] }

test('keeps code boundaries, leading zeros, and original casing across Unicode normalization', () => {
  const roster = [entry('A1'), entry('A10'), entry('001'), entry('1'), entry('Café')]
  const paths = [
    'Ａ１主图.PNG',
    'a10_COvEr.jpg',
    '001/主图.png',
    '主图-1.jpg',
    'Cafe\u0301-cover.png',
    'XA1-cover.jpg',
    'A100-cover.jpg',
    '0001-cover.jpg',
    'A1_undercover.jpg',
  ]
  const result = audit(
    roster,
    [cover],
    paths.map((path) => file(path)),
  )
  assert.deepEqual(
    result.matches.map((match) => match.targets[0]?.entryId),
    ['A1', 'A10', '001', '1', 'Café', undefined, undefined, undefined, undefined],
  )
  assert.deepEqual(result.counts, { ready: 5, missing: 0, review: 0, invalid: 0 })
})

test('matches only IDs and explicit aliases, including Chinese names and nested Windows paths', () => {
  const roster = [{ ...entry('Z9', '林青', '林青', 'Z９'), name: 'Alice', owner: 'Bob' }]
  const result = audit(
    roster,
    [cover],
    [file('incoming\\林青\\Z9\\主图\\photo.png'), file('Alice_cover.jpg'), file('Bob_cover.jpg')],
  )
  assert.deepEqual(
    result.matches.map((m) => m.source),
    ['auto', 'unmatched', 'unmatched'],
  )
  assert.deepEqual(result.matches[0].targets, [{ entryId: 'Z9', ruleId: 'cover' }])
  assert.equal(result.rows[0].status, 'ready')
})

test('Chinese IDs can touch keywords but cannot silently match part of another name', () => {
  const roster = [entry('S1', '张三'), entry('李四'), entry('A1')]
  const paths = [
    '张三主图.jpg',
    '主图张三.jpg',
    '张三丰主图.jpg',
    '老张三主图.jpg',
    '李四/产品主图.png',
    'A1产品主图.png',
    'A1详情图.png',
  ]
  const result = audit(
    roster,
    [cover, rule('detail', { keywords: ['详情'] })],
    paths.map((path) => file(path)),
  )
  assert.deepEqual(
    result.matches.map((match) => match.targets[0]?.entryId),
    ['S1', 'S1', undefined, undefined, '李四', 'A1', 'A1'],
  )
  assert.equal(result.matches[6].targets[0].ruleId, 'detail')
  const namesakes = audit([...roster, entry('张三丰')], [cover], [file('张三丰主图.jpg')])
  assert.deepEqual(namesakes.matches[0].targets, [{ entryId: '张三丰', ruleId: 'cover' }])
})

test('punctuation is literal, including dots and regular expression characters', () => {
  const ids = ['K-01', 'K_01', 'K.01', 'K(01)', 'K+01', 'K[01]', 'K01']
  const result = audit(
    ids.map((id) => entry(id)),
    [any],
    ids.map((id) => file('batch/' + id + '.pdf')),
  )
  assert.equal(result.counts.ready, ids.length)
  assert.deepEqual(
    result.matches.map((match) => match.targets[0].entryId),
    ids,
  )
  const split = audit([entry('AA/BB'), entry('pdf')], [any], [file('AA/BB.pdf')])
  assert.equal(split.matches[0].source, 'unmatched')
  assert.equal(
    audit([entry('X')], [rule('pdf', { keywords: ['pdf'] })], [file('X.pdf')]).matches[0].source,
    'unmatched',
  )
})

test('overlapping literals keep suffix IDs, even after a longer branch fails', () => {
  const roster = ['S-A-2', 'A-2-draft', '2', 'K-21-G', '21-Q'].map((id) => entry(id))
  const { matches } = audit(roster, [any], [file('S-A-2.png'), file('K-21-Q.pdf')])
  assert.equal(matches[0].source, 'ambiguous')
  assert.deepEqual(matches[0].targets.map((target) => target.entryId).sort(), ['2', 'S-A-2'])
  assert.deepEqual(matches[1].targets, [{ entryId: '21-Q', ruleId: 'any' }])
})

test('handles long repeated prefixes at the archive path limit', () => {
  const id = '名'.repeat(4080)
  const files = Array.from({ length: 8 }, (_, i) => file(id + '-' + i + '.png'))
  const result = audit([entry(id)], [rule('photos', { min: 8, max: 8 })], files)
  assert.equal(result.counts.ready, 1)
})

test('matches the exhaustive token-boundary reference for short, overlapping codes', () => {
  function codes(length: number): string[] {
    if (!length) return ['']
    return codes(length - 1).flatMap((prefix) =>
      ['A', '1', '-', '_'].map((token) => prefix + token),
    )
  }
  // Independent reference: wrap each whole word or separator in zero bytes
  // so ordinary substring search can only match on both token boundaries.
  const padded = (code: string) => '\0' + code.match(/[A-Z0-9]+|./g)!.join('\0') + '\0'
  const ids = [...codes(1), ...codes(2), ...codes(3)].sort()
  const stems = codes(5)
  const result = audit(
    ids.map((id) => entry(id)),
    [any],
    stems.map((stem) => file(stem + '.pdf')),
  )
  for (const [i, match] of result.matches.entries()) {
    const path = padded(stems[i])
    const expected = ids.filter((id) => path.includes(padded(id)))
    assert.deepEqual(
      match.targets.map((target) => target.entryId).sort(),
      expected,
      match.asset.path,
    )
  }
})

test('shared aliases, conflicting directory IDs, and multiple keywords require review', () => {
  const roster = [entry('A1', 'Shared'), entry('B2', 'SHARED')]
  const result = audit(
    roster,
    [cover, manual],
    [
      file('shared_cover.jpg'),
      file('A1/B2_manual.pdf'),
      file('A1/cover_manual.jpg'),
      file('shared/cover-manual.pdf'),
    ],
  )
  assert.deepEqual(
    result.matches.map((match) => match.targets.length),
    [2, 2, 2, 4],
  )
  assert.ok(result.matches.every((match) => match.source === 'ambiguous'))
  assert.deepEqual(result.counts, { ready: 0, missing: 0, review: 2, invalid: 0 })
  for (const row of result.rows) {
    for (const cell of row.cells) {
      assert.equal(cell.status, 'review')
      assert.deepEqual(cell.files, [])
      assert.ok(cell.candidates.includes(result.matches[3]))
    }
  }
})

test('a named item with the wrong extension stays invalid under that rule', () => {
  const fallback = rule('PDF', { extensions: ['pdf'] })
  const result = audit(
    [entry('K1')],
    [cover, fallback],
    [file('K1_cover.pdf'), file('K1_notes.PDF')],
  )
  const [photo, notes] = result.rows[0].cells
  assert.equal(result.rows[0].status, 'invalid')
  assert.equal(photo.status, 'invalid')
  assert.deepEqual(photo.files[0].failures, ['extension'])
  assert.equal(notes.status, 'ready')
  assert.equal(notes.files[0].asset.path, 'K1_notes.PDF')
})

test('extension-only rules support a single fallback, overlapping types, and optional cells', () => {
  const pdf = rule('doc', { extensions: ['pdf'] })
  const book = rule('book', { extensions: ['pdf', 'epub'], min: 0 })
  const roster = [entry('K1')]
  const wrong = audit(roster, [pdf], [file('K1.docx')])
  assert.deepEqual(wrong.matches[0].failures, ['extension'])
  const overlap = audit(roster, [pdf, book], [file('K1.pdf'), file('K1.epub'), file('K1.zip')])
  assert.deepEqual(
    overlap.matches.map((match) => match.source),
    ['ambiguous', 'auto', 'unmatched'],
  )
  assert.equal(overlap.rows[0].cells[1].status, 'review')
  assert.equal(audit(roster, [book], []).rows[0].status, 'ready')
  assert.equal(audit(roster, [any], [file('K1')]).rows[0].status, 'ready')
})

test('returns every applicable validation failure and accepts inclusive limits', () => {
  const photo = rule('photo', { extensions: ['jpg'], minWidth: 800, minHeight: 600, maxBytes: 500 })
  const original = file('img.JPG', { format: 'jpeg', size: 500, width: 800, height: 600 })
  assert.deepEqual(validate(original, photo), [])
  assert.deepEqual(validate({ ...original, size: 501, height: 599 }, photo), ['size', 'resolution'])
  assert.deepEqual(validate({ ...original, width: undefined }, photo), ['dimensions'])
  assert.deepEqual(validate({ ...original, height: NaN }, photo), ['dimensions'])
  assert.deepEqual(validate(file('bad.png', { size: 0, format: 'unknown' }), photo), [
    'empty',
    'extension',
    'signature',
    'dimensions',
  ])
  assert.deepEqual(validate(file('ok.docx', { format: 'unknown' }), any), [])
  assert.deepEqual(validate(file('odd.bin', { size: Infinity }), any), ['size'])
  assert.deepEqual(validate(file('img.png', { width: 800 }), rule('wide', { minWidth: 800 })), [])
})

test('checked signatures must agree with supported formats, including .jpg and .jpeg', () => {
  for (const extension of ['jpg', 'jpeg', 'png', 'webp', 'gif', 'pdf']) {
    const format = extension === 'jpg' ? 'jpeg' : extension
    const path = 'folder.with.dot/a.' + extension
    assert.deepEqual(validate(file(path, { format }), any), [])
    assert.deepEqual(validate(file(path, { format: 'unknown' }), any), ['signature'])
    assert.deepEqual(validate(file(path, { format: format === 'pdf' ? 'png' : 'pdf' }), any), [
      'signature',
    ])
    assert.deepEqual(validate(file(path), any), [])
  }
})

test('manual claims revalidate files and remove ambiguity, ignores do not count', () => {
  const roster = [entry('A', 'Twin'), entry('B', 'Twin')]
  const assets = [file('Twin-cover.jpg'), file('A-cover.png'), file('mystery.pdf')]
  const decisions = [
    { assetId: assets[0].id, target: { entryId: 'B', ruleId: 'cover' } },
    { assetId: assets[1].id, target: null },
    { assetId: assets[2].id, target: { entryId: 'A', ruleId: 'cover' } },
    { assetId: 'not-in-this-batch', target: null },
  ]
  const result = audit(roster, [cover], assets, decisions)
  assert.deepEqual(
    result.matches.map((m) => m.source),
    ['manual', 'ignored', 'manual'],
  )
  assert.deepEqual(result.matches[1].targets, [])
  assert.deepEqual(result.matches[2].failures, ['extension'])
  assert.equal(result.rows[0].status, 'invalid')
  assert.equal(result.rows[1].status, 'ready')
  assert.equal(result.rows[1].cells[0].files[0], result.matches[0])
  assert.ok(result.rows.every((row) => !row.cells[0].candidates.length))
})

test('multiple versions stay visible until the user chooses, and counts are by row', () => {
  const roster = [entry('A'), entry('B'), entry('C'), entry('D')]
  const assets = [
    file('A-cover.jpg'),
    file('A-cover-v2.jpg'),
    file('B-cover.gif'),
    file('C-cover.jpg'),
    file('D-cover.png'),
    file('D-manual.pdf'),
  ]
  const original = structuredClone({ roster, assets })
  const result = audit(roster, [cover, manual], assets)
  assert.deepEqual(result.counts, { ready: 1, missing: 1, invalid: 1, review: 1 })
  assert.deepEqual(
    result.rows.map((row) => row.status),
    ['review', 'invalid', 'missing', 'ready'],
  )
  assert.equal(result.rows[0].cells[0].files.length, 2)
  const resolved = audit(roster, [cover, manual], assets, [
    { assetId: 'A-cover.jpg', target: null },
  ])
  assert.equal(resolved.rows[0].status, 'missing')
  assert.equal(resolved.rows[0].cells[0].files[0].asset.path, 'A-cover-v2.jpg')
  assert.deepEqual({ roster, assets }, original)
  assert.deepEqual(result, audit(roster, [cover, manual], assets))
})

test('min and max are per cell, with invalid and competing files blocking the row', () => {
  const gallery = rule('gallery', { min: 2, max: 3 })
  const run = (...files: Asset[]) => audit([entry('A1')], [gallery], files).rows[0].status
  const files = ['A1-1', 'A1-2', 'A1-3'].map((path) => file(path))
  assert.equal(run(files[0]), 'missing')
  assert.equal(run(files[0], files[1]), 'ready')
  assert.equal(run(...files), 'ready')
  assert.equal(run(...files, file('A1-4')), 'review')
  assert.equal(run(files[0], file('A1-4', { size: 0 })), 'invalid')
})

test('protects against duplicate IDs, duplicate decisions, and stale assignments', () => {
  const files = [file('A.jpg')]
  const pick = { assetId: files[0].id, target: { entryId: 'A', ruleId: 'any' } }
  assert.throws(() => audit([entry('A'), entry('ａ')], [any], []), /Duplicate ID/)
  assert.throws(() => audit([entry('A')], [any, rule('Any')], []), /Duplicate ID/)
  assert.throws(() => audit([entry('A')], [any], [...files, ...files]), /Duplicate file ID/)
  assert.throws(() => audit([entry('A')], [any], files, [pick, pick]), /Duplicate decision/)
  assert.throws(() => audit([entry('B')], [any], files, [pick]), /no longer exists/)
  assert.throws(() => audit([entry('A')], [cover], files, [pick]), /no longer exists/)
})

test('validates the roster without coercing missing values, numbers or arrays', () => {
  const row = entry(' 001 ', ' XYZ ')
  assert.deepEqual(checkEntries([row]), [entry('001', 'XYZ')])
  assert.throws(() => checkEntries([]), /at least one/)
  assert.throws(() => checkEntries([null]), /object/)
  for (const key of ['id', 'name', 'owner', 'aliases']) {
    for (const malformed of [null, 42, true, {}]) {
      assert.throws(() => checkEntries([{ ...row, [key]: malformed }]), new RegExp(key))
    }
  }
  assert.throws(() => checkEntries([entry('  ')]), /id/)
  assert.throws(() => checkEntries([entry('001', '')]), /aliases/)
  assert.throws(() => checkEntries([entry('001', '字'.repeat(4097))]), /4,096/)
  assert.throws(() => checkEntries([{ ...row, aliases: [false] }]), /aliases/)
  assert.throws(() => checkEntries([{ ...row, alias: ['X'] }]), /unknown field/)
})

test('recipe validation normalizes extensions and rejects malformed fields and typos', () => {
  assert.deepEqual(checkRecipe(recipe), recipe)
  const parse = (fields: unknown) => checkRecipe({ ...recipe, rules: [fields] })
  assert.deepEqual(parse({ ...cover, extensions: ['.JPG', 'ＰＮＧ'] }).rules[0].extensions, [
    'jpg',
    'png',
  ])
  assert.throws(() => checkRecipe(null), /object/)
  assert.throws(() => checkRecipe({ ...recipe, version: '1' }), /version/)
  assert.throws(() => checkRecipe({ ...recipe, name: '' }), /name/)
  assert.throws(() => checkRecipe({ ...recipe, rules: [] }), /rules/)
  assert.throws(() => checkRecipe({ ...recipe, rules: Array(129).fill(any) }), /128/)
  assert.throws(() => checkRecipe({ ...recipe, rules: [cover, rule('ＣＯＶＥＲ')] }), /Duplicate/)
  for (const key of [
    'id',
    'name',
    'keywords',
    'extensions',
    'min',
    'max',
    'minWidth',
    'minHeight',
    'maxBytes',
  ]) {
    assert.throws(() => parse({ ...cover, [key]: null }), new RegExp(key))
  }
  for (const key of ['min', 'max', 'minWidth', 'minHeight', 'maxBytes']) {
    for (const bad of [-1, NaN, Infinity, 0.5, 2 ** 53, '1', true]) {
      assert.throws(() => parse({ ...cover, [key]: bad }), new RegExp(key))
    }
  }
  assert.throws(() => parse({ ...cover, min: 2 }), /exceed/)
  assert.throws(() => parse({ ...cover, min: 0, max: 0 }), /max/)
  assert.throws(() => parse({ ...cover, minWidth: 0 }), /minWidth/)
  assert.throws(() => parse({ ...cover, minHieght: 120 }), /unknown field/)
  assert.throws(() => parse({ ...cover, extensions: ['../pdf'] }), /invalid extension/)
  assert.throws(() => parse({ ...cover, keywords: [''] }), /keywords/)
})

test('allows an empty initial view and bounds the matrix before allocating it', () => {
  assert.deepEqual(audit([], [], []), {
    rows: [],
    matches: [],
    counts: { ready: 0, missing: 0, invalid: 0, review: 0 },
  })
  assert.equal(audit([], [any], [file('loose')]).matches[0].source, 'unmatched')
  assert.throws(() => audit([entry('K')], [], []), /rules/)
  assert.throws(
    () => audit(Array(10_000).fill(entry('K')), Array(101).fill(any), []),
    /1,000,000 cells/,
  )
})

test('indexes 10,000 entries and audits 30,000 files without scanning the roster per path', (t) => {
  const roster = Array.from({ length: 10_000 }, (_, i) => entry('SKU-' + i, 'alias' + i))
  const rules = [cover, manual, rule('back', { keywords: ['back'] })]
  const files = roster.flatMap(({ id, aliases }) => [
    file(id + '/主图.png'),
    file('docs/' + aliases[0] + '-manual.pdf'),
    file('batch/' + id + '_back.jpg'),
  ])
  const start = performance.now()
  const result = audit(roster, rules, files)
  t.diagnostic('10,000 × 3 audit in ' + Math.round(performance.now() - start) + ' ms')
  assert.equal(result.counts.ready, 10_000)
  assert.equal(result.matches.length, 30_000)
  assert.ok(result.matches.every((match) => match.source === 'auto' && match.targets.length === 1))
})

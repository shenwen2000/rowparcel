import assert from 'node:assert/strict'
import test from 'node:test'
import {
  groupNeeds,
  makeSheet,
  renderForm,
  sheetFilename,
  slotLimit,
} from '../src/exchange/sheets.ts'
import { acceptReply, reviewReply } from '../src/exchange/receive.ts'
import { backup, deserialize, evaluate, restore, serialize, type Project } from '../src/project.ts'
import { scan } from '../src/io/files.ts'
import type { RequestSlot, ReplyItem } from '../src/exchange/types.ts'

function batch(count = 1): Project {
  return {
    title: 'confidential customer list',
    batchId: crypto.randomUUID(),
    entries: [
      { id: '001', name: 'Cotton bag', owner: 'Zoë', aliases: ['internalCode'] },
      { id: '002', name: 'Bag XL', owner: 'Zoë', aliases: [] },
      { id: '003', name: 'Other item', owner: 'Other vendor', aliases: [] },
    ],
    recipe: {
      name: 'internal recipe',
      version: 1,
      rules: [
        {
          id: 'guide',
          name: 'User guide',
          min: count,
          max: count,
          extensions: ['txt'],
          keywords: ['guide', 'secret-tag'],
        },
      ],
    },
    files: [],
    decisions: [],
  }
}
const issue = async (p: Project, owner = 'Zoë') =>
  makeSheet(p.batchId!, groupNeeds(evaluate(p)).get(owner)!, 'en')
const attachment = (slot: RequestSlot, data = 'abc', name = 'anything.txt'): ReplyItem => ({
  entryId: slot.entryId,
  ruleId: slot.ruleId,
  token: slot.token,
  blob: new Blob([data]),
  name,
})
const incoming = (p: Project, items: ReplyItem[]) => reviewReply(p, evaluate(p), items, 'en')
const source = (path: string, text = path) => ({ path, blob: new Blob([text]) })

test('request includes only the chosen owner and public fields, even with a broken original', async () => {
  const p = batch()
  p.files = await scan([source('Private/customer info/001_guide.png')])
  const sheet = await issue(p)
  assert.equal(sheet.slots[0].replacing, 1)
  assert.equal(sheet.slots[0].count, 1)
  const json = JSON.stringify(sheet)
  for (const s of [
    p.batchId!,
    p.title,
    p.recipe.name,
    'internalCode',
    'Other item',
    'Other vendor',
    'secret-tag',
    'Private',
    '001_guide.png',
  ])
    assert.ok(!json.includes(s), s)
  assert.deepEqual(
    sheet.slots.map((s) => s.entryId),
    ['001', '002'],
  )
  assert.equal(sheet.slots[0].token, (await issue(p)).slots[0].token)
  assert.ok(sheetFilename(sheet).startsWith('RowParcel-Zoë-'))
  const groups = groupNeeds(evaluate(p))
  const mixed = Array.from(groups.values()).flat()
  await assert.rejects(makeSheet(p.batchId!, mixed, 'en'), /one owner/)
  await assert.rejects(makeSheet(p.batchId!, [mixed[0], mixed[0]], 'en'), /Duplicate/)
})

test('unassigned rows require a separate form per recipient', async () => {
  const p = batch()
  p.entries.forEach((e) => {
    e.owner = ''
  })
  const needs = groupNeeds(evaluate(p)).get('')!
  await assert.rejects(makeSheet(p.batchId!, needs, 'en'), /one owner/)
  const a = await makeSheet(p.batchId!, [needs[0]], 'en')
  const b = await makeSheet(p.batchId!, [needs[1]], 'en')
  assert.equal(a.owner, '001')
  await assert.rejects(incoming(p, [attachment(a.slots[0]), attachment(b.slots[0])]), /batch/)
})

test('form serialization treats every HTML boundary and replacement token as data', async () => {
  const p = batch()
  p.entries[0].name = '</ScRiPt><img src="https://example.invalid/$&">\n💬%%REQUEST%%$1'
  const sheet = await issue(p)
  const body = renderForm(
    '<html lang="%%LANG%%"><script type="application/json">%%REQUEST%%</script></html>',
    sheet,
  )
  assert.equal(body.match(/<\/script/gi)?.length, 1)
  assert.ok(!body.includes('<img'))
  const data = JSON.parse(body.split('json">')[1].split('</script>')[0])
  assert.deepEqual(data, JSON.parse(JSON.stringify(sheet)))
})

test('a matching ID in a different batch or revised specification cannot capture the reply', async () => {
  const p = batch()
  const slot = (await issue(p)).slots[0]
  const one = attachment(slot)
  await assert.rejects(incoming(batch(), [one]), /batch/)
  for (const edit of ['name', 'owner', 'id', 'rule', 'label', 'size', 'min', 'max', 'format']) {
    const q = structuredClone(p)
    const rule = q.recipe.rules[0]
    if (edit === 'name' || edit === 'owner' || edit === 'id') q.entries[0][edit] += 'changed'
    if (edit === 'rule') rule.id = 'changed'
    if (edit === 'label') rule.name = 'changed'
    if (edit === 'size') rule.maxBytes = 42
    if (edit === 'min') rule.min = 0
    if (edit === 'max') rule.max = 4
    if (edit === 'format') rule.extensions.push('json')
    await assert.rejects(incoming(q, [one]), /batch/)
  }
  const other = (await issue(p, 'Other vendor')).slots[0]
  await assert.rejects(incoming(p, [one, attachment(other)]), /batch/)
  await assert.rejects(incoming(p, [{ ...one, entryId: '002' }]), /batch/)
  await assert.rejects(incoming(p, [{ ...one, token: 'a'.repeat(64) }]), /batch/)
  const renamed = { ...p, title: 'Different title' }
  assert.equal((await incoming(renamed, [one])).suggested.size, 1)
})

test('partial replies accumulate, duplicate content cannot inflate a count and old versions never overwrite', async () => {
  const p = batch(2)
  const slot = (await issue(p)).slots[0]
  const a = attachment(slot, 'file one')
  const b = attachment(slot, 'file two')
  const c = attachment(slot, 'file three')
  const initial = await incoming(p, [a, { ...a, name: 'other.txt' }])
  assert.equal(initial.lines[1].blocked, 'duplicate')
  assert.throws(() => acceptReply(p, initial, new Set([1])))
  const first = acceptReply(p, initial, initial.suggested)
  assert.equal(first.files.length, 1)
  assert.equal(p.files.length, 0)
  assert.equal(evaluate(first).rows[0].status, 'missing')
  assert.throws(() => acceptReply(first, initial, new Set([0])))
  const second = await incoming(first, [a, b, c])
  assert.equal(second.lines[0].blocked, 'duplicate')
  assert.equal(second.suggested.size, 0)
  assert.throws(() => acceptReply(first, second, new Set([1, 2])), /More files/)
  const complete = acceptReply(first, second, new Set([1]))
  assert.equal(evaluate(complete).rows[0].status, 'ready')
  assert.equal(complete.files.length, 2)
  assert.equal((await incoming(complete, [c])).lines[0].blocked, 'full')
  const loaded = await restore(await backup(complete))
  assert.equal(loaded.batchId, p.batchId)
  assert.equal(evaluate(loaded).rows[0].status, 'ready')
  const projectOnly = deserialize(serialize(complete))
  const reattach = await incoming(projectOnly, [a, b])
  assert.equal(
    evaluate(acceptReply(projectOnly, reattach, reattach.suggested)).rows[0].status,
    'ready',
  )
})

test('invalid replacements never displace an original, selected valid versions retain the original as ignored', async () => {
  const p = batch()
  p.files = await scan([source('001_guide.jpg')])
  const slot = (await issue(p)).slots[0]
  const invalid = attachment(slot, 'content', 'broken.jpg')
  const valid = attachment(slot, 'corrected', 'translated.txt')
  const preview = await incoming(p, [invalid, valid])
  assert.deepEqual(preview.lines[0].failures, ['extension', 'signature'])
  assert.equal(preview.lines[0].blocked, 'invalid')
  assert.deepEqual([...preview.suggested], [1])
  const next = acceptReply(p, preview, preview.suggested)
  assert.equal(next.files.length, 2)
  assert.equal(evaluate(next).rows[0].status, 'ready')
  assert.equal(evaluate(next).matches.find((m) => m.asset.id === p.files[0].id)?.source, 'ignored')
  assert.equal(evaluate(p).rows[0].status, 'invalid')
  const ignored = { ...p, decisions: [{ assetId: preview.lines[1].file.id, target: null }] }
  assert.equal((await incoming(ignored, [valid])).lines[0].blocked, 'previous')
})

test('version conflicts and optional requirements stay with the reviewer', async () => {
  const p = batch()
  const item = attachment((await issue(p)).slots[0])
  p.files = await scan([source('001_002_guide.txt')])
  assert.equal(groupNeeds(evaluate(p)).get('Zoë'), undefined)
  assert.equal((await incoming(p, [item])).lines[0].blocked, 'conflict')
  p.files = []
  p.recipe.rules[0].min = 0
  assert.equal(groupNeeds(evaluate(p)).size, 0)
})

test('saved project batch identity, malformed identifiers, cancellation and request limits', async () => {
  const p = batch()
  assert.equal(deserialize(serialize(p)).batchId, p.batchId)
  assert.throws(() => deserialize(serialize({ ...p, batchId: 'other' })), /batch ID/)
  const legacy = deserialize(serialize({ ...p, batchId: undefined }))
  assert.equal(legacy.batchId, undefined)
  const needs = groupNeeds(evaluate(p)).get('Zoë')!
  await assert.rejects(makeSheet(p.batchId!, Array(slotLimit + 1).fill(needs[0]), 'en'), /1,000/)
  await assert.rejects(makeSheet(p.batchId!, [], 'en'), /1,000/)
  const signal = AbortSignal.abort()
  await assert.rejects(makeSheet(p.batchId!, needs, 'en', signal), { name: 'AbortError' })
  await assert.rejects(
    reviewReply(p, evaluate(p), [attachment((await issue(p)).slots[0])], 'en', { signal }),
    { name: 'AbortError' },
  )
})

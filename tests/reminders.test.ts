import assert from 'node:assert/strict'
import test from 'node:test'
import { strFromU8, unzipSync } from 'fflate'
import { audit } from '../src/engine/index.ts'
import { issuesCsv, manifestCsv, reminders } from '../src/io/delivery.ts'
import { followUpGroups } from '../src/io/reports.ts'
import { excelReport } from '../src/io/workbook.ts'
import type { Entry, Rule } from '../src/model.ts'

const rule: Rule = { id: 'doc', name: 'PDF', min: 1, max: 1, keywords: [], extensions: ['pdf'] }
const entry = (id: string, owner: string, name = ''): Entry => ({
  id,
  owner,
  name,
  aliases: ['shared'],
})

for (const lang of ['en', 'zh'] as const) {
  test(`recipient messages redact ambiguous filenames while internal reports retain them (${lang})`, () => {
    const result = audit(
      [entry('A10', 'Alex', 'Copper'), entry('B20', 'Sam', 'Marble')],
      [{ ...rule, min: 3, max: 3 }],
      [
        { id: 'sensitive', path: 'private/A10_B20_Sam_Marble_contract.pdf', size: 21 },
        { id: 'another', path: 'private/shared_secret-prices.pdf', size: 99 },
        { id: 'assigned', path: 'internal/A10_notes.txt', size: 5 },
        { id: 'unmatched', path: 'unknown-budget.pdf', size: 8 },
        { id: 'ignored', path: 'ignored-invoice.pdf', size: 10 },
      ],
      [{ assetId: 'ignored', target: null }],
    )
    const [alex, sam] = followUpGroups(result, lang)
    assert.match(alex.text, /A10 · Copper/)
    assert.match(alex.text, /A10_notes\.txt/)
    assert.doesNotMatch(alex.text, /B20|Sam|Marble/)
    assert.match(sam.text, /B20 · Marble/)
    assert.match(sam.text, lang === 'zh' ? /还缺 1 份/ : /send 1 more file/)
    assert.doesNotMatch(sam.text, /A10|Alex|Copper/)
    const notes = reminders(result, lang)
    assert.deepEqual(
      notes,
      [alex, sam].map(({ owner, text }) => ({ owner, text })),
    )
    for (const { text } of notes) {
      assert.match(text, lang === 'zh' ? /内部核对.*暂时无需补交/ : /internally.*No need to resend/)
      assert.doesNotMatch(
        text,
        /private|internal\/|contract|secret-prices|unknown-budget|ignored-invoice/,
      )
    }
    const xlsx = unzipSync(excelReport(result, lang))
    const sheet = (n: number) => strFromU8(xlsx[`xl/worksheets/sheet${n}.xml`])
    for (const report of [issuesCsv(result, lang), manifestCsv(result, lang), sheet(2), sheet(3)]) {
      assert.ok(report.includes('private/A10_B20_Sam_Marble_contract.pdf'))
      assert.ok(report.includes('private/shared_secret-prices.pdf'))
    }
    assert.doesNotMatch(sheet(4), /contract|secret-prices|unknown-budget|ignored-invoice/)
    assert.match(sheet(4), /A10_notes\.txt/)
  })

  test(`group identity uses the exact audited owner even when labels collide (${lang})`, () => {
    const unassigned = lang === 'zh' ? '未指定负责人' : 'Unassigned'
    const owners = [
      'A B',
      'A  B',
      'A\nB',
      'A\r\nB',
      'A\tB',
      'A\u00a0B',
      'A\u200bB',
      'a b',
      '',
      unassigned,
      '\u200b',
      'Café',
      'Cafe\u0301',
      '__proto__',
      'constructor',
    ]
    const roster = owners.map((owner, i) => entry('V' + i, owner))
    roster.push(entry('V100', 'A B'), entry('V101', ''), entry('V102', 'Completed'))
    const result = audit(roster, [rule], [{ id: 'ok', path: 'V102.pdf', size: 1 }])
    const groups = followUpGroups(result, lang)
    assert.deepEqual(
      groups.map((group) => group.rawOwner),
      owners,
    )
    assert.deepEqual(
      groups.slice(0, 7).map((group) => group.owner),
      Array(7).fill('A B'),
    )
    assert.deepEqual(
      groups.slice(8, 11).map((group) => group.owner),
      Array(3).fill(unassigned),
    )
    for (const group of groups) {
      const expected = result.rows
        .filter((row) => row.status !== 'ready' && row.entry.owner === group.rawOwner)
        .map((row) => row.entry.id)
      assert.deepEqual(group.text.match(/V\d+/g), expected)
      assert.doesNotMatch(group.text, /[\t\r\u200b]/)
    }
    assert.deepEqual(
      reminders(result, lang),
      groups.map(({ owner, text }) => ({ owner, text })),
    )
  })
}

test('10,000 rows with a shared alias stay isolated without inspecting candidate names', () => {
  const owners = Array.from({ length: 200 }, (_, i) => {
    const spaces = [' ', '  ', '\n', '\t']
    return 'Team' + spaces[i % spaces.length] + Math.floor(i / spaces.length)
  })
  const rows = Array.from({ length: 10_000 }, (_, i) => entry('SKU' + i, owners[i % owners.length]))
  const result = audit(rows, [rule], [{ id: 'shared', path: 'shared_private.pdf', size: 100 }])
  assert.equal(result.matches[0].targets.length, rows.length)
  Object.defineProperty(result.matches[0].asset, 'path', {
    get() {
      return assert.fail('candidate path read while building recipient messages')
    },
  })
  const groups = followUpGroups(result, 'en')
  assert.equal(groups.length, owners.length)
  assert.equal(new Set(groups.map((group) => group.owner)).size, 50)
  for (const [i, group] of groups.entries()) {
    assert.equal(group.rawOwner, owners[i])
    assert.deepEqual(
      group.text.match(/SKU\d+/g),
      Array.from(
        { length: rows.length / owners.length },
        (_, j) => 'SKU' + (j * owners.length + i),
      ),
    )
  }
})

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { strFromU8, unzipSync } from 'fflate'
import { guessColumns, parseTable, toEntries } from '../src/io/table.ts'
import { excelReport } from '../src/io/workbook.ts'
import { template } from '../src/templates.ts'
import { audit } from '../src/engine/index.ts'

const list = [
  { id: '00001', name: '=SUM(A1)', owner: '李 & Lin', aliases: ['Un<d>erscore', '_x0020_'] },
  { id: '002', name: '第二行', owner: '@a', aliases: [] },
]
const files = [{ id: 'f1', path: '00001.txt', size: 22 }]
for (const lang of ['en', 'zh'] as const) {
  test('Excel report preserves IDs, Unicode and literal cells (' + lang + ')', () => {
    const result = audit(list, template('single', lang).rules, files)
    const binary = excelReport(result, lang)
    const parts = unzipSync(binary)
    const table = parseTable(binary, 'checks.xlsx')
    assert.deepEqual(toEntries(table, guessColumns(table.headers)), list)
    for (let i = 1; i <= 4; i++) {
      const text = strFromU8(parts['xl/worksheets/sheet' + i + '.xml'])
      assert.ok(text.includes('state="frozen"'))
      assert.ok(text.includes('autoFilter'))
      assert.doesNotMatch(text, /<f[ >]/)
    }
    assert.match(strFromU8(parts['xl/worksheets/sheet1.xml']), /00001/)
    assert.match(strFromU8(parts['xl/worksheets/sheet2.xml']), /002/)
    assert.match(strFromU8(parts['xl/worksheets/sheet3.xml']), /00001\.txt/)
    assert.match(strFromU8(parts['xl/worksheets/sheet4.xml']), /第二行/)
  })
}
test('Excel does not silently truncate cells longer than its text limit', () => {
  const result = audit(
    [{ ...list[0], name: 'a'.repeat(32768) }],
    template('single', 'en').rules,
    files,
  )
  assert.throws(() => excelReport(result, 'en'), /text limit/)
})

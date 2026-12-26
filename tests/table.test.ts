import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, strFromU8, zipSync, Zip, ZipDeflate, ZipPassThrough } from 'fflate'
import { guessColumns, parseDelimited, parseTable, toEntries } from '../src/io/table.ts'
import { readZip } from '../src/io/zip.ts'

test('CSV handles a BOM, escaped quotes, multiline fields and physical row numbers', () => {
  const table = parseDelimited(
    '\uFEFF名称,ＳＫＵ,负责人,别名\r\n"White, ""S""\r\nTee",001,  林 , A | B || \r\n\r\nOther,,Lee,',
  )
  assert.deepEqual(guessColumns(table.headers), { id: 1, name: 0, owner: 2, aliases: 3 })
  assert.deepEqual(table.records[0], ['White, "S"\nTee', '001', '  林 ', ' A | B || '])
  assert.throws(() => toEntries(table, guessColumns(table.headers)), /Row 5.*ID/)
  table.records.pop()
  assert.deepEqual(toEntries(table, guessColumns(table.headers)), [
    { id: '001', name: 'White, "S"\nTee', owner: '林', aliases: ['A', 'B'] },
  ])
})

test('TSV and semicolon detection skip quoted punctuation and respect Excel sep directives', () => {
  assert.deepEqual(parseDelimited('ID\t"Title, text"\r001\t"a\tb"').records, [['001', 'a\tb']])
  assert.deepEqual(parseDelimited('"ID";"name, owner"\n001;"a;b"').records, [['001', 'a;b']])
  assert.deepEqual(parseDelimited('sep=;\nID;Name, Owner\n01;A, B').records, [['01', 'A, B']])
  assert.deepEqual(parseDelimited('ID,Name\n  "01" , "a""b" ').records, [['01', 'a"b']])
  assert.deepEqual(parseDelimited('\t\nID,Name\n001,Blue').records, [['001', 'Blue']])
})

test('single-column paste keeps the first actual ID and never guesses numeric types', () => {
  const table = parseDelimited('\n 001 \n\n009007199254740993\n2025-01-01\n=1+2\n')
  assert.deepEqual(table.headers, ['ID'])
  assert.deepEqual(
    toEntries(table, { id: 0 }).map((row) => row.id),
    ['001', '009007199254740993', '2025-01-01', '=1+2'],
  )
  assert.deepEqual(parseDelimited('SKU\n004\n004').records, [['004'], ['004']])
  assert.deepEqual(parseDelimited('A').records, [['A']])
  assert.deepEqual(toEntries(parseDelimited('学号\n01'), { id: 0 }), [
    { id: '01', name: '', owner: '', aliases: [] },
  ])
})

test('column guesses use the full header and validate manual mappings', () => {
  assert.deepEqual(guessColumns(['Owner', 'Product Name', 'Student_ID', 'Aliases']), {
    owner: 0,
    name: 1,
    id: 2,
    aliases: 3,
  })
  assert.deepEqual(guessColumns(['货号', '产品名称', '联系人', '别名']), {
    id: 0,
    name: 1,
    owner: 2,
    aliases: 3,
  })
  assert.deepEqual(guessColumns(['Custom', 'Not an owner', 'NAMES']), { id: 0 })
  assert.deepEqual(guessColumns(['No.', 'Name', 'SKU']), { id: 2, name: 1 })
  assert.deepEqual(guessColumns(['序号', '姓名', '学号']), { id: 2, name: 1 })
  assert.deepEqual(
    guessColumns(['姓名 / Name', '学号 (必填)', 'Owner (optional)', '别名（用 | 分隔）']),
    {
      id: 1,
      name: 0,
      owner: 2,
      aliases: 3,
    },
  )
  const table = parseDelimited('a,b,c\nX,Y,Z')
  assert.throws(() => toEntries(table, { id: -1 }), /id column/)
  assert.throws(() => toEntries(table, { id: 1, name: 3 }), /name column/)
  assert.deepEqual(toEntries(table, { id: 2, owner: 0 }), [
    { id: 'Z', name: '', owner: 'X', aliases: [] },
  ])
})

test('input errors flag malformed quotes, inconsistent widths and empty rosters', () => {
  for (const text of ['', '\n\n  ', 'ID\n', 'ID,Name\n,\n']) {
    assert.throws(() => parseDelimited(text), /Empty table/)
  }
  assert.throws(() => parseDelimited('id,name\n01,"broken\nrow'), /Row 2.*unclosed/)
  assert.throws(() => parseDelimited('id,name\n01,"closed"oops'), /Row 2.*quote/)
  assert.throws(() => parseDelimited('id,name\n01,b"ad'), /Row 2.*quote/)
  assert.throws(() => parseDelimited('id,name\n01,a,b'), /Row 2.*3 columns/)
  assert.throws(() => parseDelimited('id,name\n\n01'), /Row 3.*1 column/)
  assert.throws(() => parseDelimited('x,'.repeat(512) + 'a'), /512 columns/)
})

test('files decode UTF-8 and UTF-16 exports and reject binary or unsupported input', () => {
  assert.deepEqual(parseTable(strToU8('\uFEFFID\n001'), 'R.CSV').records, [['001']])
  const data = Buffer.from('\uFEFF编号\t名称\r\n001\t测试', 'utf16le')
  assert.deepEqual(parseTable(data, 'r.tsv').records, [['001', '测试']])
  assert.deepEqual(parseTable(data.swap16(), 'r.txt').records, [['001', '测试']])
  assert.throws(() => parseTable(Uint8Array.of(255, 255), 'r.csv'), /UTF-8/)
  assert.throws(() => parseTable(Uint8Array.of(0), 'r.csv'), /Invalid text/)
  assert.throws(() => parseTable(data, 'old.xls'), /Unsupported/)
  assert.throws(() => parseTable(data, 'bad.xlsx'), /ZIP/)
  assert.throws(() => parseTable(new Uint8Array(16 * 1024 * 1024 + 1), 'large.csv'), /16 MiB/)
})

const xml = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships'
const workbook = 'xl/workbook.xml'
const links = 'xl/_rels/workbook.xml.rels'
const first = 'xl/worksheets/sheet9.xml'
const relationships =
  '<Relationships xmlns="' +
  pkg +
  '">' +
  '<Relationship Id="r1" Type="' +
  rel +
  '/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="r9" Type="' +
  rel +
  '/worksheet" Target="/xl/worksheets/sheet9.xml"/>' +
  '<Relationship Id="r2" Type="' +
  rel +
  '/sharedStrings" Target="sharedStrings.xml"/>' +
  '<Relationship Id="r3" Type="' +
  rel +
  '/styles" Target="styles.xml"/></Relationships>'

// Real DEFLATE-compressed OOXML with out-of-order sheet filenames, rich text and number styles.
function xlsx(rows: string, overrides: Record<string, string> = {}) {
  const parts: Record<string, string> = {
    '[Content_Types].xml':
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      [
        [workbook, 'sheet.main'],
        [first, 'worksheet'],
        ['xl/worksheets/sheet1.xml', 'worksheet'],
        ['xl/sharedStrings.xml', 'sharedStrings'],
        ['xl/styles.xml', 'styles'],
      ]
        .map(
          ([path, type]) =>
            '<Override PartName="/' +
            path +
            '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.' +
            type +
            '+xml"/>',
        )
        .join('') +
      '</Types>',
    '_rels/.rels':
      '<Relationships xmlns="' +
      pkg +
      '"><Relationship Id="r0" Type="' +
      rel +
      '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    [workbook]:
      '<workbook xmlns="' +
      xml +
      '" xmlns:r="' +
      rel +
      '"><sheets>' +
      '<sheet name="Roster" sheetId="9" r:id="r9"/><sheet name="Other" sheetId="1" r:id="r1"/>' +
      '</sheets></workbook>',
    [links]: relationships,
    [first]: '<worksheet xmlns="' + xml + '"><sheetData>' + rows + '</sheetData></worksheet>',
    'xl/worksheets/sheet1.xml': '<worksheet xmlns="' + xml + '"><sheetData/></worksheet>',
    'xl/sharedStrings.xml':
      '<sst xmlns="' +
      xml +
      '"><si><t>SKU</t></si>' +
      '<si><r><t>Blue</t></r><r><t xml:space="preserve"> &amp; Green</t></r>' +
      '<rPh sb="0" eb="1"><t>ignore</t></rPh></si></sst>',
    'xl/styles.xml':
      '<styleSheet xmlns="' +
      xml +
      '"><numFmts count="1">' +
      '<numFmt numFmtId="164" formatCode="0000"/></numFmts>' +
      '<cellStyleXfs count="1"><xf numFmtId="164"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164"/></cellXfs></styleSheet>',
    ...overrides,
  }
  return zipSync(
    Object.fromEntries(Object.entries(parts).map(([path, text]) => [path, strToU8(text)])),
    { level: 6 },
  )
}

const header =
  '<row r="2"><c r="A2" t="s"><v>0</v></c>' +
  '<c r="B2" t="inlineStr"><is><t>Name</t></is></c>' +
  '<c r="C2" t="inlineStr"><is><t>Owner</t></is></c>' +
  '<c r="D2" t="inlineStr"><is><t>Aliases</t></is></c></row>'

test('XLSX follows workbook order and preserves sparse columns, inline/shared text and zero padding', () => {
  const bytes = xlsx(
    header +
      '<row r="5"><c r="A5" s="1"><v>7</v></c><c r="B5" t="s"><v>1</v></c>' +
      '<c r="D5" t="inlineStr"><is><r><t>A|</t></r><r><t><![CDATA[B & C]]></t></r></is></c></row>' +
      '<row r="6"><c t="inlineStr"><is><t>00015678901234567890</t></is></c>' +
      '<c t="str"><f>CONCAT("Foo","Bar")</f><v>FooBar</v></c><c t="b"><v>1</v></c></row>' +
      '<row r="8"><c r="A8" s="1"><v>1.23E+2</v></c><c r="B8" t="inlineStr"><is><t>_x005F_x0041_</t></is></c>' +
      '<c r="XFD8" s="0"/></row>',
  )
  const table = parseTable(bytes, 'Roster.XLSX')
  assert.deepEqual(table.headers, ['SKU', 'Name', 'Owner', 'Aliases'])
  assert.deepEqual(toEntries(table, guessColumns(table.headers)), [
    { id: '0007', name: 'Blue & Green', owner: '', aliases: ['A', 'B & C'] },
    { id: '00015678901234567890', name: 'FooBar', owner: 'TRUE', aliases: [] },
    { id: '0123', name: '_x0041_', owner: '', aliases: [] },
  ])
})

test('XLSX handles multi-chunk sheet XML with multibyte characters', () => {
  const rows = Array.from(
    { length: 1200 },
    (_, i) =>
      '<row><c><v>' + i + '</v></c><c t="inlineStr"><is><t>名字😀' + i + '</t></is></c></row>',
  )
  const table = parseTable(xlsx(header + rows.join('')), 'roster.xlsx')
  assert.equal(table.records.length, rows.length)
  for (const [i, row] of table.records.entries()) {
    assert.deepEqual(row, [String(i), '名字😀' + i, '', ''])
  }
})

test('XLSX numbers never round through binary floating point', () => {
  const values = ['0012', '1.23456789012345E14', '2.34E-4', '0', '12.000', '-12.25']
  const rows = values.map((v) => '<row><c><v>' + v + '</v></c></row>').join('')
  const table = parseTable(xlsx(header + rows), 'roster.xlsx')
  assert.deepEqual(
    table.records.map((record) => record[0]),
    ['0012', '123456789012345', '0.000234', '0', '12', '-12.25'],
  )
  for (const value of ['9007199254740993', '1.23456789012345E17']) {
    assert.throws(
      () => parseTable(xlsx(header + '<row><c r="A3"><v>' + value + '</v></c></row>'), 'r.xlsx'),
      /A3.*15.*Text/,
    )
  }
})

test('XLSX errors identify the true source row or cell instead of dropping it', () => {
  const bad = (cell: string) =>
    parseTable(xlsx(header + '<row r="17">' + cell + '</row>'), 'r.xlsx')
  assert.throws(() => toEntries(bad('<c r="B17" t="s"><v>1</v></c>'), { id: 0 }), /Row 17.*ID/)
  assert.throws(() => bad('<c r="A17" t="s"><v>5</v></c>'), /shared string.*A17/)
  assert.throws(() => bad('<c r="C17"><f>1+1</f></c>'), /C17.*cached/)
  assert.throws(() => bad('<c r="B17" t="e"><v>#VALUE!</v></c>'), /error.*B17/)
  assert.throws(() => bad('<c r="B17" s="5"><v>12</v></c>'), /style.*B17/)
  assert.throws(() => bad('<c r="A17"/><c r="A17"/>'), /column order/)
  assert.throws(() => bad('<c r="B99"/>'), /reference.*17/)
})

test('XLSX rejects empty sheets, invalid XML, unsafe relationships and over-expanded shared strings', () => {
  const bad = (overrides: Record<string, string>) => parseTable(xlsx('', overrides), 'r.xlsx')
  assert.throws(() => bad({}), /Empty table/)
  assert.throws(() => bad({ [workbook]: '<workbook/>' }), /sheet reference/)
  assert.throws(() => bad({ [first]: '<worksheet><sheetData>' }), /unclosed/i)
  assert.throws(() => bad({ [first]: '<!DOCTYPE worksheet><worksheet/>' }), /document types/)
  assert.throws(
    () => bad({ [links]: relationships.replace('/xl/worksheets/', '../private/') }),
    /Unsafe/,
  )
  assert.throws(
    () => bad({ [links]: relationships.replace('Id="r9"', 'Id="r9" TargetMode="External"') }),
    /external/,
  )
  assert.throws(() => bad({ '../oops': '' }), /Unsafe/)
  const huge = xlsx('<row><c t="s"><v>0</v></c></row>'.repeat(514), {
    'xl/sharedStrings.xml': '<sst><si><t>' + 'a'.repeat(32767) + '</t></si></sst>',
  })
  assert.throws(() => parseTable(huge, 'huge.xlsx'), /expands/)
})

const limits = { maxFiles: 10, maxBytes: 1024 * 1024 }

test('Windows .NET ZipArchive uses backslash paths, UTF-8 names, regular files and an empty directory', () => {
  // Generated in memory by System.IO.Compression.ZipArchive on Windows.
  const fixture = Buffer.from(
    'UEsDBBQAAAgIAAAAIVA6crIZFAAAABIAAAAOAAAA6b2Q5Lu2XDAwMS50eHTzSM3JyVdIK8rPVQjPzEvJLy8GAFBLAwQUAAAACAAAACFQFXHFoSAAAAAbAAAACQAAAElOREVYLmNzdgEbAOT/57yW5Y+3LOWQjeensA0KMDAxLOa1i+ivlQ0KUEsDBBQAAAgAAAAAIVAAAAAAAAAAAAAAAAAKAAAA56m655uu5b2VXFBLAQIUABQAAAgIAAAAIVA6crIZFAAAABIAAAAOAAAAAAAAAAAAAAAAAAAAAADpvZDku7ZcMDAxLnR4dFBLAQIUABQAAAAIAAAAIVAVccWhIAAAABsAAAAJAAAAAAAAAAAAAAAAAEAAAABJTkRFWC5jc3ZQSwECFAAUAAAIAAAAACFQAAAAAAAAAAAAAAAACgAAAAAAAAAAAAAAAACHAAAA56m655uu5b2VXFBLBQYAAAAAAwADAKsAAACvAAAAAAA=',
    'base64',
  )
  const files = readZip(fixture, limits)
  assert.deepEqual(Object.keys(files), ['齐件/001.txt', 'INDEX.csv'])
  assert.equal(strFromU8(files['齐件/001.txt']), 'Hello from Windows')
  assert.deepEqual(parseTable(files['INDEX.csv'], 'INDEX.csv').records, [['001', '测试']])
})

test('fflate streamed ZIP entries with data descriptors and a large DEFLATE stream round-trip', () => {
  const chunks: Uint8Array[] = []
  const writer = new Zip((error, data) => {
    if (error) throw error
    chunks.push(data)
  })
  const bytes = new Uint8Array(128 * 1024)
  let state = 1337
  for (let i = 0; i < bytes.length; i++) {
    state = Math.imul(state, 1664525) + 1013904223
    bytes[i] = state >>> 24
  }
  for (const file of [new ZipPassThrough('assets/01.jpg'), new ZipDeflate('assets/02.jpg')]) {
    writer.add(file)
    file.push(bytes, true)
  }
  writer.end()
  const files = readZip(Buffer.concat(chunks), limits)
  assert.deepEqual(files['assets/01.jpg'], bytes)
  assert.deepEqual(files['assets/02.jpg'], bytes)
})

test('ZIP checks all paths, name collisions and limits before inflating selected files', () => {
  for (const name of [
    '../x',
    'x/../y',
    'x\\..\\y',
    'C:\\x',
    '\\\\server\\x',
    '/etc/x',
    'x//y',
    'x/NUL.txt',
    '．．/x',
  ]) {
    assert.throws(() => readZip(zipSync({ [name]: strToU8('x') }), limits, () => false), /Unsafe/)
  }
  const clash = zipSync({ 'A.png': strToU8('a'), 'a.PNG': strToU8('b') })
  assert.throws(() => readZip(clash, limits), /Duplicate ZIP/)
  const zip = zipSync({ 'a.txt': strToU8('1'), 'b.txt': strToU8('2'.repeat(1000)) })
  assert.deepEqual(Object.keys(readZip(zip, limits, (name) => name === 'a.txt')), ['a.txt'])
  assert.throws(() => readZip(zip, { ...limits, maxFiles: 1 }), /limit/)
  assert.throws(() => readZip(zip, { ...limits, maxBytes: 1000 }, () => false), /expanded/)
  assert.throws(() => readZip(zip, { ...limits, maxEntryBytes: 999 }), /expanded/)
  assert.throws(() => readZip(zip.subarray(0, zip.length - 1), limits), /Invalid/)
})

test('ZIP verifies checksums, local headers and actual DEFLATE output sizes', () => {
  const stored = zipSync({ sample: strToU8('content') }, { level: 0 })
  stored[36] ^= 1
  assert.throws(() => readZip(stored, limits), /checksum/)
  stored[30] ^= 1
  assert.throws(() => readZip(stored, limits), /Invalid/)
  const compressed = zipSync({ sample: strToU8('x'.repeat(1024 * 128)) }, { level: 6 })
  const view = new DataView(compressed.buffer)
  const directory = view.getUint32(compressed.length - 6, true)
  view.setUint32(directory + 24, 10, true)
  view.setUint32(22, 10, true)
  assert.throws(() => readZip(compressed, limits), /exceeds its declared size/)
})

test('ZIP refuses links, encryption and split archives', () => {
  const bytes = zipSync({ 'file.dat': strToU8('content') })
  const view = new DataView(bytes.buffer)
  const directory = view.getUint32(bytes.length - 6, true)
  view.setUint32(directory + 38, 0xa1ff0000, true)
  assert.throws(() => readZip(bytes, limits), /symbolic links/)
  view.setUint32(directory + 38, 0, true)
  view.setUint16(directory + 8, 1, true)
  assert.throws(() => readZip(bytes, limits), /Encrypted/)
  view.setUint16(bytes.length - 18, 1, true)
  assert.throws(() => readZip(bytes, limits), /Multi-volume/)
})

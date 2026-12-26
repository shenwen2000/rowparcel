import { strToU8, zipSync } from 'fflate'
import type { Audit, Language, Status } from '../model.ts'
import { planDelivery } from './delivery.ts'
import { issueRows, manifestRows, reminders, status } from './reports.ts'

const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const pack = 'http://schemas.openxmlformats.org/package/2006'
const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.'
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
const palette = [
  ['FFFFFF', '11634F'],
  ['263630', 'FFFFFF'],
  ['263630', 'F4F7F5'],
  ['0E6749', 'DEF4E8'],
  ['804A03', 'FFF1CE'],
  ['344F9A', 'E6EDFF'],
  ['9C353E', 'FDE8E8'],
]
const stateStyle: Record<Status, number> = { ready: 4, missing: 5, review: 6, invalid: 7 }

function styleSheet() {
  const font = (color: string, bold: boolean) =>
    '<font>' +
    (bold ? '<b/>' : '') +
    '<sz val="11"/><color rgb="FF' +
    color +
    '"/><name val="Calibri"/></font>'
  const fills = palette
    .map(
      ([, color]) =>
        '<fill><patternFill patternType="solid"><fgColor rgb="FF' +
        color +
        '"/><bgColor indexed="64"/></patternFill></fill>',
    )
    .join('')
  const formats = palette
    .map(
      (_, index) =>
        `<xf numFmtId="49" fontId="${index + 1}" fillId="${index + 2}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center" horizontal="left" wrapText="1" indent="1"/></xf>`,
    )
    .join('')
  return `<styleSheet xmlns="${main}">
  <fonts count="8">${font('263630', false)}${palette.map(([color], i) => font(color, i === 0 || i > 2)).join('')}</fonts>
  <fills count="9"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills}</fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>${formats}</cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`
}

function escapeXml(value: string) {
  return value
    .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
    .replace(
      /[\u0000-\u0008\u000b-\u000d\u000e-\u001f\ufffe\uffff]/g,
      (c) => '_x' + c.charCodeAt(0).toString(16).padStart(4, '0') + '_',
    )
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function letter(index: number) {
  let n = index + 1,
    result = ''
  while (n) {
    n--
    result = String.fromCharCode(65 + (n % 26)) + result
    n = Math.floor(n / 26)
  }
  return result
}

interface Sheet {
  name: string
  widths: number[]
  rows: string[][]
  freezeID?: boolean
  style?: (row: number, col: number) => number | undefined
}
function worksheet(sheet: Sheet, lang: Language) {
  const { rows, widths } = sheet
  const range = 'A1:' + letter(widths.length - 1) + rows.length
  const columns = widths
    .map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`)
    .join('')
  let size = 0
  const body = rows
    .map((row, i) => {
      let height = i === 0 ? 30 : 24
      const cells = row
        .map((value, j) => {
          if (value.length > 32767)
            throw new Error(
              lang === 'en'
                ? 'A cell exceeds the Excel text limit. Download CSV and text reports instead.'
                : '单元格内容超出 Excel 字数上限，请下载 CSV 和文本文案。',
            )
          const style = i === 0 ? 1 : (sheet.style?.(i - 1, j) ?? (i % 2 ? 2 : 3))
          const lines = value
            .split('\n')
            .reduce(
              (n, line) =>
                n +
                Math.max(
                  1,
                  Math.ceil(line.replace(/[^\x00-\x7f]/g, 'xx').length / (widths[j] - 4)),
                ),
              0,
            )
          height = Math.min(406, Math.max(height, lines * 16 + 8))
          // Inline text is intentional. Numeric identifiers and leading formula characters are data.
          return `<c r="${letter(j)}${i + 1}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
        })
        .join('')
      size += cells.length
      if (size > 22 * 1024 * 1024) throw budgetError(lang)
      return `<row r="${i + 1}" ht="${height}" customHeight="1">${cells}</row>`
    })
    .join('')
  const frozen = sheet.freezeID
    ? 'xSplit="1" topLeftCell="B2" activePane="bottomRight"'
    : 'topLeftCell="A2" activePane="bottomLeft"'
  return `<worksheet xmlns="${main}"><dimension ref="${range}"/>
  <sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="1" ${frozen} state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="24"/><cols>${columns}</cols><sheetData>${body}</sheetData>
  ${rows.length > 1 ? '<autoFilter ref="' + range + '"/>' : ''}
  <pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>`
}

function budgetError(lang: Language) {
  return new Error(
    lang === 'zh'
      ? 'Excel 报告过大，请缩小批次或改用 CSV。'
      : 'Excel report is too large. Use CSV reports or split this batch.',
  )
}

export function excelReport(result: Audit, lang: Language) {
  const zh = lang === 'zh'
  const rules = result.rows[0]?.cells.map((c) => c.rule) ?? []
  const n = result.rows.length * (5 + rules.length) + result.matches.length * 10
  if (n > 240000) throw budgetError(lang)
  const paths = new Map(planDelivery(result).map((f) => [f.asset.id, f.path]))
  const header = zh
    ? ['编号', '名称', '负责人', '别名', '状态']
    : ['ID', 'Name', 'Owner', 'Aliases', 'Status']
  const sheets: Sheet[] = [
    {
      name: zh ? '核对表' : 'Checklist',
      freezeID: true,
      widths: [21, 31, 22, 24, 22, ...rules.map(() => 23)],
      rows: [
        [...header, ...rules.map((rule) => rule.name)],
        ...result.rows.map((row) => [
          row.entry.id,
          row.entry.name,
          row.entry.owner,
          row.entry.aliases.join('|'),
          status[row.status][lang],
          ...row.cells.map(
            (c) =>
              status[c.status][lang] +
              ' · ' +
              c.files.length +
              (c.candidates.length ? ' (+' + c.candidates.length + '?)' : ''),
          ),
        ]),
      ],
      style: (i, j) =>
        j === 4
          ? stateStyle[result.rows[i].status]
          : j >= 5
            ? stateStyle[result.rows[i].cells[j - 5].status]
            : undefined,
    },
    {
      name: zh ? '问题清单' : 'Issues',
      widths: [21, 31, 22, 20, 23, 48, 60],
      rows: issueRows(result, lang),
    },
    {
      name: zh ? '文件去向' : 'Manifest',
      widths: [40, 45, 17, 20, 28, 21, 21, 19, 54, 68],
      rows: manifestRows(result, lang, paths),
    },
    {
      name: zh ? '补件文案' : 'Follow-ups',
      widths: [25, 94],
      rows: [
        zh ? ['负责人', '补件内容'] : ['Owner', 'Message'],
        ...reminders(result, lang).map((g) => [g.owner, g.text]),
      ],
    },
  ]
  if (sheets.reduce((n, s) => n + s.rows.length * s.widths.length, 0) > 250000)
    throw budgetError(lang)
  const files: Record<string, Uint8Array> = {}
  let sum = 0
  function add(path: string, content: string) {
    const data = strToU8(xml + content)
    sum += data.length
    if (data.length > 32 * 1024 * 1024 || sum > 60 * 1024 * 1024) throw budgetError(lang)
    files[path] = data
  }
  add(
    '[Content_Types].xml',
    `<Types xmlns="${pack}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${mime}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${mime}styles+xml"/>${sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="' + mime + 'worksheet+xml"/>').join('')}</Types>`,
  )
  add(
    '_rels/.rels',
    `<Relationships xmlns="${pack}/relationships"><Relationship Id="rId1" Type="${office}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  )
  add(
    'xl/workbook.xml',
    `<workbook xmlns="${main}" xmlns:r="${office}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((s, i) => '<sheet name="' + s.name + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('')}</sheets></workbook>`,
  )
  add(
    'xl/_rels/workbook.xml.rels',
    `<Relationships xmlns="${pack}/relationships">${sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="' + office + '/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('')}<Relationship Id="styles" Type="${office}/styles" Target="styles.xml"/></Relationships>`,
  )
  add('xl/styles.xml', styleSheet())
  sheets.forEach((s, i) => add('xl/worksheets/sheet' + (i + 1) + '.xml', worksheet(s, lang)))
  return zipSync(files, { level: 4, mtime: new Date(2000, 0, 1) })
}

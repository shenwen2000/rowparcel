import type { Columns, Entry, Table } from '../model.ts'
import { tableLimit as maxInput } from './limits.ts'
import { readXlsx } from './xlsx.ts'

const maxColumns = 512
const maxRows = 100_000
const maxCells = 1_000_000

// Keep physical row numbers for diagnostics, including after blank rows and multiline fields.
const sourceRows = new WeakMap<Table, number[]>()
type AddRow = (values: string[], line: number) => void

function collect(read: (add: AddRow) => void, sparse = false): Table {
  const records: string[][] = []
  const lines: number[] = []
  let headers: string[] = []
  let characters = 0
  read((values, line) => {
    if (values.length > maxColumns) throw new Error('Row ' + line + ' exceeds 512 columns.')
    // Count every shared-string reference before trimming or normalizing it.
    for (const value of values) characters += value?.length ?? 0
    if (characters > maxInput) throw new Error('Table expands to more than 16 Mi characters.')
    if (!values.some((value) => value.trim())) return
    if (!headers.length) {
      // A pasted list of IDs can omit the header. A single recognized ID header is consumed.
      if (values.length === 1 && !matches(values[0], 'id') && !matches(values[0], 'serial')) {
        headers = ['ID']
      } else {
        headers = Array.from(values, (value, i) => value?.trim() || 'Column ' + (i + 1))
        return
      }
    }
    if (values.length > headers.length || (!sparse && values.length < headers.length)) {
      const width = values.length + (values.length === 1 ? ' column' : ' columns')
      throw new Error('Row ' + line + ' has ' + width + '. Expected ' + headers.length + '.')
    }
    if (records.length >= maxRows || (records.length + 1) * headers.length > maxCells) {
      throw new Error('Table exceeds 100,000 rows or 1,000,000 cells. Split the list into parts.')
    }
    records.push(sparse ? headers.map((_, i) => values[i] ?? '') : values)
    lines.push(line)
  })
  if (!records.length) throw new Error('Empty table. Include at least one data row.')
  const table = { headers, records }
  sourceRows.set(table, lines)
  return table
}

// Detect separators on the first nonempty logical line, ignoring punctuation inside quotes.
function separator(text: string): string {
  let quoted = false
  let commas = 0
  let semicolons = 0
  let tabs = false
  let populated = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    if (quoted) continue
    if (char === '\n' || char === '\r') {
      if (populated) break
      tabs = false
    } else if (char === '\t') tabs = true
    else if (char === ',') commas++
    else if (char === ';') semicolons++
    if (char.trim()) populated = true
  }
  return tabs ? '\t' : semicolons > commas ? ';' : ','
}

/** Parse UTF text without coercing IDs, dates, or spreadsheet formulas. */
export function parseDelimited(text: string): Table {
  if (text.length > maxInput) throw new Error('Text exceeds the 16 Mi character limit.')
  if (text.includes('\0')) throw new Error('Invalid text. Save as a UTF-8 CSV or XLSX file.')
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const directive = /^sep=([,;\t])\n/i.exec(text)
  const delimiter = directive?.[1] ?? separator(text)
  return collect((add) => {
    let line = directive ? 2 : 1
    let startLine = line
    let row: string[] = []
    let start = directive?.[0].length ?? 0
    let quoted = false
    let endQuote = -1
    for (let i = start; i <= text.length; i++) {
      const char = text[i]
      if (quoted) {
        if (char === '\n') line++
        if (char === '"') {
          if (text[i + 1] === '"') i++
          else {
            quoted = false
            endQuote = i
          }
        }
      } else if (char === delimiter || char === '\n' || i === text.length) {
        if (row.length >= maxColumns) throw new Error('Row ' + startLine + ' exceeds 512 columns.')
        const value =
          endQuote < 0 ? text.slice(start, i) : text.slice(start, endQuote).replace(/""/g, '"')
        row.push(value)
        if (char !== delimiter) {
          add(row, startLine)
          row = []
          startLine = ++line
        }
        start = i + 1
        endQuote = -1
      } else if (char === '"' && endQuote < 0 && !text.slice(start, i).trim()) {
        quoted = true
        start = i + 1
      } else if (char === '"' || (endQuote >= 0 && char.trim())) {
        throw new Error('Row ' + startLine + ' has an unexpected character near a quote.')
      }
    }
    if (quoted) throw new Error('Row ' + startLine + ' has an unclosed quoted field.')
  })
}

export function parseTable(bytes: Uint8Array, filename: string): Table {
  if (bytes.length > maxInput)
    throw new Error('Table file exceeds 16 MiB. Split the list into parts.')
  if (/\.xlsx$/i.test(filename)) return collect((add) => readXlsx(bytes, add), true)
  if (!/\.(csv|tsv|txt)$/i.test(filename)) {
    throw new Error('Unsupported table format. Use CSV, TSV, TXT or XLSX.')
  }
  let encoding = 'utf-8'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'utf-16le'
  if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'utf-16be'
  let text: string
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Cannot decode table text. Save as a UTF-8 CSV or XLSX file.')
  }
  return parseDelimited(text)
}

const labels = {
  id: (
    'sku skuid skucode productsku id code itemid productid itemcode ' +
    'productcode studentid studentno studentnumber employeeid partnumber barcode orderid orderno ' +
    '编号 編號 编码 代码 货号 貨號 商品编号 产品编号 产品编码 商品编码 物料编码 条码 ' +
    '学号 學號 工号 员工编号 sku编号 sku编码 订单号 单号 发票号'
  ).split(' '),
  serial: ['number', 'no', 'ref', 'reference', '序号', '序號'],
  name: (
    'name title productname itemname studentname fullname description ' +
    '名称 名稱 姓名 名字 品名 商品名 产品名 商品名称 产品名称 标题 描述'
  ).split(' '),
  owner:
    'owner assignee assignedto ownername contact team 负责人 負責人 责任人 跟进人 联系人 归属 所属团队'.split(
      ' ',
    ),
  aliases:
    'aliases alias alternateids alternativeids keywords synonyms 别名 別名 别称 备用编号 其他编号 匹配词 关键词 关键字'.split(
      ' ',
    ),
}

function matches(label: string, field: keyof typeof labels): boolean {
  // A long first line may be a pasted value, not a column label.
  if (label.length > 256) return false
  return label
    .normalize('NFKC')
    .toLowerCase()
    .split('/')
    .some((part) => {
      const key = part
        .replace(/\((?:optional|required|可选|必填|[^()]*\|[^()]*)\)\s*$/, '')
        .replace(/[\s._\-#():*]+/g, '')
      return labels[field].includes(key)
    })
}

export function guessColumns(headers: string[]): Columns {
  // A leading row counter ("No.", "序号") is weaker evidence than a named key like SKU.
  let id = headers.findIndex((header) => matches(header, 'id'))
  if (id < 0) id = headers.findIndex((header) => matches(header, 'serial'))
  const columns: Columns = { id: Math.max(0, id) }
  for (const field of ['name', 'owner', 'aliases'] as const) {
    const used = Object.values(columns)
    const index = headers.findIndex((header, i) => !used.includes(i) && matches(header, field))
    if (index >= 0) columns[field] = index
  }
  return columns
}

export function toEntries(table: Table, columns: Columns): Entry[] {
  for (const field of ['id', 'name', 'owner', 'aliases'] as const) {
    const index = columns[field]
    if (index === undefined && field !== 'id') continue
    if (
      index === undefined ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= table.headers.length
    ) {
      throw new Error('Select a valid ' + field + ' column.')
    }
  }
  const lines = sourceRows.get(table)
  return table.records.map((row, i) => {
    const get = (column?: number) => (column === undefined ? '' : (row[column]?.trim() ?? ''))
    const id = get(columns.id)
    if (!id) throw new Error('Row ' + (lines?.[i] ?? i + 2) + ' is missing an ID.')
    return {
      id,
      name: get(columns.name),
      owner: get(columns.owner),
      aliases: get(columns.aliases)
        .split('|')
        .map((value) => value.trim())
        .filter(Boolean),
    }
  })
}

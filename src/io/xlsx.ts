import { SaxesParser } from 'saxes'
import { readZip } from './zip.ts'

type Attributes = Record<string, string>
type Parts = Record<string, Uint8Array>
type AddRow = (values: string[], line: number) => void
interface Visitor {
  open?: (tag: string, attrs: Attributes, parent?: string) => void
  text?: (value: string, tag: string) => void
  close?: (tag: string) => void
}

const limits = { maxFiles: 2048, maxBytes: 64 * 1024 * 1024, maxEntryBytes: 32 * 1024 * 1024 }
const workbook = 'xl/workbook.xml'
const relationships = 'xl/_rels/workbook.xml.rels'

/** Stream XML events instead of constructing a document tree or evaluating workbook content. */
function visit(parts: Parts, path: string, root: string, visitor: Visitor): void {
  if (!parts[path]) throw new Error('Missing XLSX part "' + path + '".')
  const parser = new SaxesParser({ xmlns: false })
  const stack: string[] = []
  parser.on('error', (error) => {
    throw new Error('Invalid XLSX XML in ' + path + ' at ' + error.message)
  })
  parser.on('doctype', () => {
    throw new Error('XLSX document types are unsupported.')
  })
  parser.on('opentag', ({ name, attributes }) => {
    const tag = name.slice(name.lastIndexOf(':') + 1)
    if (!stack.length && tag !== root) throw new Error('Expected an XLSX ' + root + ' element.')
    if (stack.length >= 64) throw new Error('XLSX XML nesting exceeds the limit.')
    visitor.open?.(tag, attributes, stack.at(-1))
    stack.push(tag)
  })
  const text = (value: string) => visitor.text?.(value, stack[stack.length - 1])
  parser.on('text', text)
  parser.on('cdata', text)
  parser.on('closetag', () => {
    const tag = stack.pop()!
    visitor.close?.(tag)
  })
  const bytes = parts[path]
  const encoding =
    bytes[0] === 255 && bytes[1] === 254
      ? 'utf-16le'
      : bytes[0] === 254 && bytes[1] === 255
        ? 'utf-16be'
        : 'utf-8'
  const decoder = new TextDecoder(encoding, { fatal: true })
  for (let offset = 0; offset < bytes.length; offset += 65536) {
    parser.write(decoder.decode(bytes.subarray(offset, offset + 65536), { stream: true }))
  }
  parser.write(decoder.decode()).close()
}

function target(attrs: Attributes): string {
  let raw: string
  try {
    raw = decodeURIComponent(attrs.Target ?? '')
  } catch {
    throw new Error('Invalid XLSX relationship path.')
  }
  const path = raw.startsWith('/') ? raw.slice(1) : 'xl/' + raw.replace(/^\.\//, '')
  if (
    !raw ||
    (attrs.TargetMode && attrs.TargetMode !== 'Internal') ||
    !path.startsWith('xl/') ||
    /[\\:?#\0]/.test(path) ||
    path.split('/').some((part) => !part || part === '.' || part === '..')
  )
    throw new Error('Unsafe or external XLSX relationship.')
  return path
}

// Sheet order is defined in workbook.xml. The first sheet need not be named sheet1.xml.
function locate(parts: Parts) {
  let first: string | undefined
  visit(parts, workbook, 'workbook', {
    open(tag, attrs, parent) {
      if (tag === 'sheet' && parent === 'sheets' && first === undefined) {
        first = Object.entries(attrs).find(([key]) => key.endsWith(':id'))?.[1] ?? ''
      }
    },
  })
  if (!first) throw new Error('The XLSX workbook has no first sheet reference.')
  let sheet = ''
  let strings = 'xl/sharedStrings.xml'
  let styles = 'xl/styles.xml'
  visit(parts, relationships, 'Relationships', {
    open(tag, attrs) {
      if (tag !== 'Relationship') return
      const kind = attrs.Type?.split('/').at(-1)
      if (attrs.Id === first) {
        if (sheet || (kind && kind !== 'worksheet'))
          throw new Error('Invalid first worksheet reference.')
        sheet = target(attrs)
      } else if (kind === 'sharedStrings') strings = target(attrs)
      else if (kind === 'styles') styles = target(attrs)
    },
  })
  if (!sheet) throw new Error('Missing relationship for the first XLSX worksheet.')
  return { sheet, strings, styles }
}

function unescapeText(value: string): string {
  // One pass preserves an escaped literal such as _x005F_x0041_.
  const result = value.replace(/_x([0-9a-f]{4})_/gi, (_, code) =>
    String.fromCharCode(parseInt(code, 16)),
  )
  if (result.includes('\0')) throw new Error('An XLSX text value contains a null character.')
  return result
}

function sharedStrings(parts: Parts, path: string): string[] {
  const values: string[] = []
  if (!parts[path]) return values
  let current = ''
  let phonetic = false
  visit(parts, path, 'sst', {
    open(tag) {
      if (tag === 'si') current = ''
      if (tag === 'rPh') phonetic = true
    },
    text(value, tag) {
      if (tag === 't' && !phonetic) current += value
    },
    close(tag) {
      if (tag === 'rPh') phonetic = false
      if (tag === 'si') {
        if (values.length >= 1_000_000) throw new Error('Too many XLSX shared strings.')
        values.push(unescapeText(current))
      }
    },
  })
  return values
}

function padding(parts: Parts, path: string): number[] {
  const formats = new Map<string, number>()
  const styles: number[] = []
  if (!parts[path]) return styles
  visit(parts, path, 'styleSheet', {
    open(tag, attrs, parent) {
      if (tag === 'numFmt' && parent === 'numFmts') {
        const mask = attrs.formatCode?.split(';', 1)[0]
        if (mask && /^0{1,255}$/.test(mask)) formats.set(attrs.numFmtId, mask.length)
      }
      if (tag === 'xf' && parent === 'cellXfs') styles.push(formats.get(attrs.numFmtId) ?? 0)
    },
  })
  return styles
}

// Expand exponents in decimal text. Converting an identifier to a JS number would
// silently round it. Long integers may already have been rounded by Excel.
function numberText(value: string, width: number, ref: string): string {
  const match = /^([+-]?)(\d*)(?:\.(\d*))?(?:[Ee]([+-]?\d+))?$/.exec(value)
  if (!match || !(match[2] || match[3]) || value.length > 1024)
    throw new Error('Invalid XLSX number at ' + ref + '.')
  const [, sign, whole, fraction = '', exponent] = match
  const power = Number(exponent ?? 0)
  if (Math.abs(power) > 324) throw new Error('Invalid XLSX exponent at ' + ref + '.')
  const digits = whole + fraction
  const point = whole.length + power
  let integer = point <= 0 ? '0' : digits.slice(0, point).padEnd(point, '0')
  const fractional = ('0'.repeat(Math.max(0, -point)) + digits.slice(Math.max(0, point))).replace(
    /0+$/,
    '',
  )
  if (exponent !== undefined) integer = integer.replace(/^0+(?=\d)/, '')
  if (integer.replace(/^0+/, '').length > 15) {
    throw new Error(
      'Cell ' + ref + ' exceeds 15 numeric digits. Restore the original ID as Text in Excel.',
    )
  }
  return sign + (fractional ? integer + '.' + fractional : integer.padStart(width, '0'))
}

interface Cell {
  ref: string
  type: string
  style: string
  value: string
  formula: boolean
}

function valueOf(cell: Cell, strings: string[], widths: number[]): string {
  const { type, value, ref, style } = cell
  if (cell.formula && !value)
    throw new Error('Formula at ' + ref + ' has no cached value. Paste values first.')
  if (type === 'e') throw new Error('Spreadsheet error at ' + ref + '. Fix the cell before import.')
  if (type === 'inlineStr' || type === 'str' || type === 'd') return unescapeText(value)
  if (type === 's') {
    if (!/^\d+$/.test(value) || strings[Number(value)] === undefined)
      throw new Error('Invalid shared string at ' + ref + '.')
    return strings[Number(value)]
  }
  if (type === 'b' && (value === '1' || value === '0')) return value === '1' ? 'TRUE' : 'FALSE'
  if (type !== 'n') throw new Error('Unsupported XLSX cell type at ' + ref + '.')
  if (!value) return ''
  if (!/^\d+$/.test(style) || (style !== '0' && widths[Number(style)] === undefined)) {
    throw new Error('Invalid number style at ' + ref + '.')
  }
  return numberText(value.trim(), widths[Number(style)] ?? 0, ref)
}

function worksheet(
  parts: Parts,
  path: string,
  strings: string[],
  widths: number[],
  add: AddRow,
): void {
  let row: string[] | undefined
  let line = 0
  let column = 0
  let cell: Cell | undefined
  let phonetic = false
  visit(parts, path, 'worksheet', {
    open(tag, attrs, parent) {
      if (tag === 'row' && parent === 'sheetData') {
        const next = attrs.r === undefined ? line + 1 : Number(attrs.r)
        if (!Number.isInteger(next) || next <= line || next > 1048576)
          throw new Error('Invalid XLSX row number.')
        line = next
        row = []
        column = 0
      } else if (tag === 'c' && parent === 'row' && row) {
        const ref = attrs.r ?? 'row ' + line + ', column ' + (column + 1)
        let next = column + 1
        if (attrs.r !== undefined) {
          const match = /^([A-Z]{1,3})(\d{1,7})$/.exec(ref)
          if (!match || Number(match[2]) !== line)
            throw new Error('Invalid reference at row ' + line + '.')
          next = 0
          for (const letter of match[1]) next = next * 26 + letter.charCodeAt(0) - 64
        }
        if (next <= column || next > 16384) throw new Error('Invalid column order at ' + ref + '.')
        column = next
        cell = { ref, type: attrs.t ?? 'n', style: attrs.s ?? '0', value: '', formula: false }
      } else if (tag === 'f' && cell) cell.formula = true
      else if (tag === 'rPh') phonetic = true
    },
    text(value, tag) {
      if (cell && !phonetic && (cell.type === 'inlineStr' ? tag === 't' : tag === 'v')) {
        cell.value += value
      }
    },
    close(tag) {
      if (tag === 'rPh') phonetic = false
      if (tag === 'c' && cell && row) {
        const value = valueOf(cell, strings, widths)
        if (value) row[column - 1] = value
        cell = undefined
      }
      if (tag === 'row' && row) {
        add(row, line)
        row = undefined
      }
    },
  })
}

export function readXlsx(bytes: Uint8Array, add: AddRow): void {
  const index = readZip(bytes, limits, (name) => name === workbook || name === relationships)
  const { sheet, strings, styles } = locate(index)
  const parts = readZip(
    bytes,
    limits,
    (name) => name === sheet || name === strings || name === styles,
  )
  worksheet(parts, sheet, sharedStrings(parts, strings), padding(parts, styles), add)
}

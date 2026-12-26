import { ZipPassThrough } from 'fflate'
import type { Asset, Audit, Cell, Language } from '../model.ts'
import { archiveLimit, fileLimit } from './limits.ts'
import { buildManifest } from './reports.ts'

export { issuesCsv, reminders } from './reports.ts'

/** Includes file data, paths, headers and the central directory. */
export const MAX_DELIVERY_BYTES = archiveLimit

const messages = {
  empty: {
    en: 'No files to export. Complete at least one row with files first.',
    zh: '没有可交付的文件。请先完成至少一行，并确保其中有文件。',
  },
  limit: {
    en: 'The ZIP exceeds the limit of 256 MiB or 50,000 files. Split the roster into smaller batches.',
    zh: '交付包超过 256 MiB 或 50,000 个文件。请将清单拆成较小的批次再导出。',
  },
  changed: {
    en: 'The file size changed after checking. Scan the folder again.',
    zh: '核对后文件大小发生变化。请重新扫描文件夹。',
  },
  archive: {
    en: 'Could not create the ZIP. Try a smaller batch.',
    zh: '未能创建交付包。请尝试减少本批文件数量。',
  },
}

export class DeliveryError extends Error {
  readonly code: keyof typeof messages
  readonly path: string

  constructor(code: keyof typeof messages, path = '') {
    super([messages[code].en, path].filter(Boolean).join(' '))
    this.name = 'DeliveryError'
    this.code = code
    this.path = path
  }

  localized(lang: Language): string {
    return [messages[this.code][lang], this.path].filter(Boolean).join(' ')
  }
}

const encoder = new TextEncoder()
const deviceName = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM\d|LPT\d) *(?:\.|$)/i
const hiddenName = /^(?:~\$|(?:__MACOSX|THUMBS\.DB|DESKTOP\.INI)$)/i

/** Normalize before filtering so compatibility characters cannot reintroduce separators. */
function component(value: string, budget: number): string {
  const clean = value
    .normalize('NFKC')
    .replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>:"/\\|?*⁄∕]+/gu, '_')
    .replace(/^[.\s]+|\.\.+/gu, '_')
  // encodeInto stops on code point boundaries, even for multibyte names.
  const end =
    clean.length * 3 <= budget
      ? clean.length
      : encoder.encodeInto(clean, new Uint8Array(budget)).read
  return clean.slice(0, end).replace(/[.\s]+$/u, '')
}

function suffix(path: string): string {
  const name = path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1)
  const index = name.lastIndexOf('.')
  const ext = index > 0 ? component(name.slice(index + 1), 32) : ''
  return ext ? '.' + ext : ''
}

/** Keep generated suffixes reserved too, e.g. when the next input is literally "A-2". */
function unique(used: Map<string, number>, stem: string, ext = ''): string {
  const key = (stem + ext).toUpperCase().normalize('NFC')
  let n = used.get(key)
  if (n === undefined) {
    used.set(key, 1)
    return stem + ext
  }
  let candidate: string
  let folded: string
  do {
    n++
    candidate = stem + '-' + n + ext
    folded = candidate.toUpperCase().normalize('NFC')
  } while (used.has(folded))
  used.set(key, n)
  used.set(folded, 1)
  return candidate
}

function eligible(cell: Cell): boolean {
  return (
    cell.status === 'ready' &&
    !cell.candidates.length &&
    cell.files.length >= cell.rule.min &&
    cell.files.length <= cell.rule.max &&
    cell.files.every(
      (file) =>
        (file.source === 'auto' || file.source === 'manual') &&
        !file.failures.length &&
        file.asset.size > 0,
    )
  )
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** Preserve roster and rule order. Never use input paths directly as ZIP paths. */
export function planDelivery(audit: Audit): { asset: Asset; path: string }[] {
  const files: { asset: Asset; path: string }[] = []
  const folders = new Map<string, number>()
  for (const row of audit.rows) {
    if (row.status !== 'ready' || !row.cells.every(eligible)) continue
    if (!row.cells.some((cell) => cell.files.length)) continue
    const id = component(row.entry.id, 56) || 'row'
    const folder = unique(folders, deviceName.test(id) || hiddenName.test(id) ? '_' + id : id)
    const names = new Map<string, number>()
    for (const cell of row.cells) {
      if (!cell.files.length) continue
      const label = component(cell.rule.name, 72) || 'file'
      const assets = cell.files.map((file) => file.asset)
      assets.sort((a, b) => compare(a.path, b.path) || compare(a.id, b.id))
      for (const [i, asset] of assets.entries()) {
        const number = String(i + 1).padStart(2, '0')
        const name = unique(names, [folder, label, number].join('_'), suffix(asset.path))
        files.push({ asset, path: folder + '/' + name })
      }
    }
  }
  return files
}

export function manifestCsv(audit: Audit, lang: Language): string {
  const paths = new Map(planDelivery(audit).map((item) => [item.asset.id, item.path]))
  return buildManifest(audit, lang, paths)
}

/** Store files directly in one pre-sized output buffer. Only one source is loaded at a time. */
export async function packDelivery(
  audit: Audit,
  load: (asset: Asset) => Promise<Uint8Array>,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array<ArrayBuffer>> {
  const plan = planDelivery(audit)
  if (!plan.length) throw new DeliveryError('empty')

  if (plan.length > fileLimit) throw new DeliveryError('limit')
  // The batch limits fit classic ZIP. STORE needs no data descriptors when sizes are known.
  const localHeader = 30
  const directoryHeader = 46
  const endRecord = 22
  let directory = 0
  let directorySize = 0
  const entries = plan.map(({ asset, path }) => {
    const { size } = asset
    if (!Number.isSafeInteger(size)) throw new DeliveryError('changed', asset.path)
    const name = encoder.encode(path)
    directory += localHeader + name.length + size
    directorySize += directoryHeader + name.length
    if (directory + directorySize + endRecord > MAX_DELIVERY_BYTES) throw new DeliveryError('limit')
    return { asset, path, name, size }
  })

  let output: Uint8Array<ArrayBuffer>
  try {
    output = new Uint8Array(directory + directorySize + endRecord)
  } catch {
    throw new DeliveryError('archive')
  }
  // Mirror zipSync(level: 0) without retaining all the input bytes. The streaming
  // fflate writer emits different descriptor flags in its local and directory headers.
  const view = new DataView(output.buffer)
  const u16 = (at: number, value: number) => view.setUint16(at, value, true)
  const u32 = (at: number, value: number) => view.setUint32(at, value, true)
  let local = 0
  let central = directory
  for (const [i, { asset, path, name, size }] of entries.entries()) {
    const data = await load(asset)
    if (data.byteLength !== size) throw new DeliveryError('changed', asset.path)
    const entry = new ZipPassThrough(path)
    entry.ondata = () => {}
    entry.push(data, true)
    u32(local, 0x04034b50)
    u16(local + 4, 20)
    u16(local + 6, name.length === path.length ? 0 : 0x800) // UTF-8
    u16(local + 12, 0x2821) // DOS date 2000-01-01, fixed for reproducibility
    u32(local + 14, entry.crc)
    u32(local + 18, size)
    u32(local + 22, size)
    u16(local + 26, name.length)
    output.set(name, local + localHeader)
    output.set(data, local + localHeader + name.length)

    u32(central, 0x02014b50)
    u16(central + 4, 20)
    output.copyWithin(central + 6, local + 4, local + localHeader)
    u32(central + 42, local)
    output.set(name, central + directoryHeader)
    local += localHeader + name.length + size
    central += directoryHeader + name.length
    onProgress?.(i + 1, plan.length)
  }
  u32(central, 0x06054b50)
  u16(central + 8, plan.length)
  u16(central + 10, plan.length)
  u32(central + 12, directorySize)
  u32(central + 16, directory)
  return output
}

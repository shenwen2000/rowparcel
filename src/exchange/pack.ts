import { zipSync } from 'fflate'
import { validate } from '../engine/index.ts'
import { visiblePath } from '../io/files.ts'
import { inspect } from '../io/inspect.ts'
import type { Failure } from '../model.ts'
import { slotLimit } from './sheets.ts'
import type { RequestSheet, RequestSlot } from './types.ts'

const MiB = 1024 * 1024
const headerBytes = 4 * MiB
const encoder = new TextEncoder()
export const replyFileLimit = 2000
export const replyBytesLimit = 128 * MiB
export const replyFormat = {
  kind: 'rowparcel-return',
  version: 1,
  manifest: 'rowparcel-return.json',
  manifestLimit: 4 * MiB,
  archiveLimit: 136 * MiB,
} as const

const deviceName = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM\d|LPT\d) *(?:\.|$)/i

/** Preserve the original leaf name exactly. Reject a name that cannot be used portably. */
export function safeReplyName(value: unknown): value is string {
  if (typeof value !== 'string' || !value || value.length > 255) return false
  const key = value.normalize('NFKC')
  return (
    key.trim() === key &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}<>:"/\\|?*⁄∕]|\.$/u.test(key) &&
    !deviceName.test(key) &&
    visiblePath(key) &&
    encoder.encode(value).length <= 255
  )
}

// Separate numbered directories keep duplicate leaf names intact, even on Windows.
export function replyPath(index: number, name: string): string {
  return 'files/' + String(index + 1).padStart(4, '0') + '/' + name
}

type Target = Pick<RequestSlot, 'token' | 'entryId' | 'ruleId'>

export function isReplyTarget(value: unknown): value is Target {
  if (typeof value !== 'object' || !value || Array.isArray(value)) return false
  const { token, entryId, ruleId } = value as Target
  return (
    typeof token === 'string' &&
    token.length === 64 &&
    /^[0-9a-f]+$/.test(token) &&
    [entryId, ruleId].every(
      (id) => typeof id === 'string' && id.length > 0 && id.length <= 4096 && id.trim() === id,
    )
  )
}

const slotKeys = new Set([
  'token',
  'entryId',
  'name',
  'ruleId',
  'label',
  'count',
  'replacing',
  'extensions',
  'minWidth',
  'minHeight',
  'maxBytes',
])

function extension(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/^\./, '')
}

/** Validate the JSON embedded in a stand-alone request before presenting any slots. */
export function checkSheet(value: unknown): RequestSheet {
  const sheet = value as RequestSheet | null
  const invalid = () =>
    new Error(
      sheet?.lang === 'zh'
        ? '补件单格式无效或内容不完整，请向发件人索取新的补件单。'
        : 'This request form is invalid or incomplete. Ask the sender for a fresh copy.',
    )
  if (
    !sheet ||
    typeof sheet !== 'object' ||
    Array.isArray(sheet) ||
    sheet.version !== 1 ||
    Object.keys(sheet).length !== 4 ||
    typeof sheet.owner !== 'string' ||
    (sheet.lang !== 'en' && sheet.lang !== 'zh') ||
    !Array.isArray(sheet.slots) ||
    !sheet.slots.length ||
    sheet.slots.length > slotLimit
  )
    throw invalid()
  const tokens = new Set<string>()
  let size = 0
  for (const slot of sheet.slots) {
    if (
      !isReplyTarget(slot) ||
      tokens.has(slot.token) ||
      Object.keys(slot).some((key) => !slotKeys.has(key)) ||
      typeof slot.name !== 'string' ||
      typeof slot.label !== 'string' ||
      !slot.label.trim() ||
      !Number.isSafeInteger(slot.count) ||
      slot.count < 1 ||
      !Number.isSafeInteger(slot.replacing) ||
      slot.replacing < 0 ||
      [slot.minWidth, slot.minHeight, slot.maxBytes].some(
        (n) => n !== undefined && (!Number.isSafeInteger(n) || n < 1),
      ) ||
      !Array.isArray(slot.extensions) ||
      !slot.extensions.every(
        (ext) => typeof ext === 'string' && /^[\p{L}\p{N}][\p{L}\p{N}+_-]*$/u.test(extension(ext)),
      )
    )
      throw invalid()
    size += JSON.stringify(slot).length
    if (size > 2_000_000) throw invalid()
    tokens.add(slot.token)
  }
  return sheet
}

function problems(slot: RequestSlot, file: File, bytes: Uint8Array): Failure[] {
  return validate(
    {
      id: slot.token,
      path: file.name,
      size: file.size,
      ...inspect(bytes.subarray(0, headerBytes)),
    },
    {
      id: slot.ruleId,
      name: slot.label,
      keywords: [],
      extensions: slot.extensions.map(extension),
      min: 1,
      max: slot.count,
      minWidth: slot.minWidth,
      minHeight: slot.minHeight,
      maxBytes: Math.min(slot.maxBytes ?? replyBytesLimit, replyBytesLimit),
    },
  )
}

export async function checkAttachment(slot: RequestSlot, file: File): Promise<Failure[]> {
  const head = await file.slice(0, headerBytes).arrayBuffer()
  return problems(slot, file, new Uint8Array(head))
}

const failures: Record<Failure, [string, string]> = {
  empty: ['The file is empty.', '文件为空。'],
  size: ['The file exceeds the size limit.', '文件超出大小限制。'],
  extension: ['The file extension is not allowed.', '文件扩展名不符合要求。'],
  signature: ['The file contents do not match the extension.', '文件内容与扩展名不符。'],
  dimensions: ['Cannot read image dimensions.', '无法读取图片尺寸。'],
  resolution: ['The image is too small.', '图片尺寸低于要求。'],
}

/** Submit any subset of a request. Only public row/rule identifiers and the selected
 * leaf names travel with the original bytes. No personal paths, timestamps or other slots.
 */
export async function packReply(
  sheet: RequestSheet,
  attachments: Map<string, File[]>,
): Promise<Uint8Array<ArrayBuffer>> {
  checkSheet(sheet)
  const zh = sheet.lang === 'zh'
  const error = (en: string, chinese: string) => new Error(zh ? chinese : en)
  const archiveError = () =>
    error(
      'The return ZIP is too large to create. Send fewer files at a time.',
      '回传包过大，请分批提交。',
    )
  const known = new Set(sheet.slots.map((slot) => slot.token))
  if (
    !(attachments instanceof Map) ||
    attachments.size > known.size ||
    [...attachments].some(([token, items]) => !known.has(token) || !Array.isArray(items))
  ) {
    throw error(
      'Files do not match the request. Select them again.',
      '文件与补件单不匹配，请重新选择。',
    )
  }

  // Check the entire selection and its metadata budget before reading any file bodies.
  const jobs: { slot: RequestSlot; file: File; size: number; path: string }[] = []
  const files: (Target & { path: string })[] = []
  const manifest = { kind: replyFormat.kind, version: replyFormat.version, files }
  let metadata = encoder.encode(JSON.stringify(manifest)).length
  let total = 0
  for (const slot of sheet.slots) {
    const selected = attachments.get(slot.token) ?? []
    if (selected.length > slot.count) {
      throw error('Too many files for one requirement.', '所选文件数超过该项需要的份数。')
    }
    if (jobs.length + selected.length > replyFileLimit) {
      throw error('Select up to 2,000 files per ZIP.', '每个回传包最多包含 2,000 份文件。')
    }
    for (const file of selected) {
      const name = file?.name
      if (!(file instanceof Blob) || !safeReplyName(name)) {
        throw error(
          'A filename is hidden, unsafe or too long. Rename it and select the file again.',
          '文件名隐藏、含特殊字符或过长，请重命名后重新选择。',
        )
      }
      const size = file.size
      if (!Number.isSafeInteger(size) || size < 1) {
        throw error('Empty file. Choose another file.', '文件为空，请重新选择。')
      }
      total += size
      if (total > replyBytesLimit) {
        throw error(
          'Selected files exceed 128 MiB. Send fewer at a time.',
          '原件合计超过 128 MiB，请分批提交。',
        )
      }
      if (slot.maxBytes !== undefined && size > slot.maxBytes) {
        throw new Error(name + ' — ' + failures.size[zh ? 1 : 0])
      }
      const { token, entryId, ruleId } = slot
      const path = replyPath(jobs.length, name)
      const item = { token, entryId, ruleId, path }
      metadata += encoder.encode(JSON.stringify(item)).length + (files.length ? 1 : 0)
      if (metadata > replyFormat.manifestLimit) throw archiveError()
      files.push(item)
      jobs.push({ slot, file, size, path })
    }
  }
  if (!jobs.length) throw error('Select at least one file.', '请至少选择一份文件。')

  const entries: Record<string, Uint8Array> = {
    [replyFormat.manifest]: encoder.encode(JSON.stringify(manifest)),
  }
  for (const { slot, file, size, path } of jobs) {
    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await file.arrayBuffer())
    } catch {
      throw error('Cannot read a file. Select the files again.', '无法读取文件，请重新选择。')
    }
    if (
      bytes.length !== size ||
      file.size !== size ||
      file.name !== path.slice(path.lastIndexOf('/') + 1)
    ) {
      throw error('A file changed. Select the files again.', '文件已更改，请重新选择。')
    }
    // Recheck the exact bytes being sent, even when the form has already previewed them.
    const [problem] = problems(slot, file, bytes)
    if (problem) throw new Error(file.name + ' — ' + failures[problem][zh ? 1 : 0])
    entries[path] = bytes
  }
  let zip: Uint8Array<ArrayBuffer>
  try {
    zip = zipSync(entries, { level: 0, mtime: new Date(2000, 0, 1) })
  } catch {
    throw archiveError()
  }
  if (zip.length > replyFormat.archiveLimit) throw archiveError()
  return zip
}

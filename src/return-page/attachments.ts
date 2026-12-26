import { checkAttachment, replyBytesLimit, safeReplyName } from '../exchange/pack.ts'
import type { RequestSlot } from '../exchange/types.ts'
import type { Failure } from '../model.ts'

export type Issue = Failure | 'unsafe' | 'oversize' | 'unreadable'

export interface Attachment {
  file: File
  issues: Issue[] | null
  key?: string | symbol
  sample?: string
  duplicateOf?: number
}

export interface RequestRow {
  slot: RequestSlot
  index: number
  files: Attachment[]
  busy: boolean
}

export function accepted(item: Attachment) {
  return item.issues?.length === 0 && item.duplicateOf === undefined
}

export function summarize(rows: RequestRow[]) {
  let requested = 0,
    ready = 0,
    excluded = 0,
    selected = 0,
    bytes = 0
  for (const row of rows) {
    requested += row.slot.count
    selected += row.files.length
    for (const item of row.files) {
      if (accepted(item)) {
        ready++
        bytes += item.file.size
      } else if (item.issues !== null) excluded++
    }
  }
  return { requested, ready, excluded, selected, bytes, busy: rows.some((row) => row.busy) }
}

export function collect(rows: RequestRow[]) {
  const result = new Map<string, File[]>()
  for (const row of rows) {
    const files = row.files.filter(accepted).map((item) => item.file)
    if (files.length) result.set(row.slot.token, files)
  }
  return result
}

// Some local document viewers lack Web Crypto. A short sample narrows the
// search, but only a full byte comparison can declare two originals equal.
async function compareLocally(item: Attachment, peers: Attachment[]) {
  const { file } = item
  const end = new Uint8Array(await file.slice(-512).arrayBuffer())
  item.sample = String.fromCharCode(...end)
  const block = 256 * 1024
  for (const peer of peers) {
    if (!peer.key || file.size !== peer.file.size || peer.sample !== item.sample) continue
    let same = true
    for (let offset = 0; offset < file.size - end.length; offset += block) {
      const a = new Uint8Array(await file.slice(offset, offset + block).arrayBuffer())
      const b = new Uint8Array(await peer.file.slice(offset, offset + block).arrayBuffer())
      if (!a.every((value, i) => value === b[i])) {
        same = false
        break
      }
    }
    if (same) return peer.key
  }
  return Symbol()
}

// Compare contents only within a requirement and only when sizes coincide.
// Chunking avoids reading a potentially large original into a single buffer.
async function contentKey(item: Attachment, peers: Attachment[]) {
  if (!globalThis.crypto?.subtle) return compareLocally(item, peers)
  const { file } = item
  let key = file.size + ':'
  const block = 4 * 1024 * 1024
  for (let offset = 0; offset < file.size; offset += block) {
    const bytes = await file.slice(offset, offset + block).arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    key += String.fromCharCode(...new Uint8Array(digest))
  }
  return key
}

// After a removal, a previously excluded copy can become the only original.
export function markCopies(row: RequestRow) {
  const first = new Map<string | symbol, number>()
  for (const [index, item] of row.files.entries()) {
    delete item.duplicateOf
    if (!item.key || item.issues?.length !== 0) continue
    const earlier = first.get(item.key)
    if (earlier === undefined) first.set(item.key, index)
    else item.duplicateOf = earlier
  }
}

export async function checkRow(row: RequestRow) {
  const sizes = new Map<number, number>()
  for (const item of row.files) {
    const { file } = item
    if (item.issues === null) {
      try {
        if (!safeReplyName(file.name)) item.issues = ['unsafe']
        else if (file.size > replyBytesLimit) item.issues = ['oversize']
        else item.issues = await checkAttachment(row.slot, file)
      } catch {
        item.issues = ['unreadable']
      }
    }
    if (!item.issues.length) sizes.set(file.size, (sizes.get(file.size) ?? 0) + 1)
  }
  for (const item of row.files) {
    if (item.key || item.issues?.length || (sizes.get(item.file.size) ?? 0) < 2) continue
    try {
      item.key = await contentKey(item, row.files)
    } catch {
      item.issues = ['unreadable']
    }
  }
  markCopies(row)
}

import type { Asset } from '../model.ts'
import { inspect } from './inspect.ts'
import { readZip } from './zip.ts'

export interface Source {
  path: string
  blob: Blob
}
export interface Material extends Asset {
  blob: Blob
}
export interface ScanOptions {
  signal?: AbortSignal
  onProgress?: (done: number, total: number, path: string) => void
}

const blockSize = 4 * 1024 * 1024
import { archiveLimit, fileLimit } from './limits.ts'
export { archiveLimit, fileLimit, tableLimit } from './limits.ts'

export function visiblePath(path: string) {
  return !path
    .split('/')
    .some(
      (part) =>
        part.startsWith('.') ||
        part.startsWith('~$') ||
        /^(?:__macosx|thumbs\.db|desktop\.ini)$/i.test(part),
    )
}

export function cleanPath(input: string) {
  const path = input.replaceAll('\\', '/')
  if (
    path.length > 4096 ||
    /[\x00-\x1f]|^[a-z]:/i.test(path) ||
    path.split('/').some((part) => !part || part === '..' || part === '.')
  ) {
    throw new Error('Invalid relative file path: ' + input.slice(0, 120))
  }
  return path
}

/** Same file + same path = same decision key, including across unpack/repack.
 * Fixed blocks bound peak RAM even when an input is a very large video.
 * This key is private to the workspace format, not a standard file checksum. */
export async function identify(blob: Blob, signal?: AbortSignal) {
  if (!globalThis.crypto?.subtle)
    throw new Error('Open RowParcel from a local file, localhost or HTTPS.')
  const count = Math.max(1, Math.ceil(blob.size / blockSize))
  const digests = new Uint8Array(count * 32)
  let metadata: ReturnType<typeof inspect> = { format: 'unknown' }
  for (let i = 0; i < count; i++) {
    signal?.throwIfAborted()
    const block = await blob.slice(i * blockSize, (i + 1) * blockSize).arrayBuffer()
    if (!i) metadata = inspect(new Uint8Array(block))
    const digest = await crypto.subtle.digest('SHA-256', block)
    digests.set(new Uint8Array(digest), i * 32)
  }
  const key = count === 1 ? digests : new Uint8Array(await crypto.subtle.digest('SHA-256', digests))
  return { key: Array.from(key, (b) => b.toString(16).padStart(2, '0')).join(''), metadata }
}

export async function material(source: Source, signal?: AbortSignal): Promise<Material> {
  const path = cleanPath(source.path)
  const { blob } = source
  const { key, metadata } = await identify(blob, signal)
  return { id: key + ':' + path, path, size: blob.size, blob, ...metadata }
}

export function mergeFiles(previous: Material[], incoming: Material[]) {
  const files = new Map(previous.map((item) => [item.id, item]))
  for (const item of incoming) files.set(item.id, item)
  if (files.size > fileLimit)
    throw new Error('Too many files. Split the input into smaller batches.')
  return [...files.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
}

export async function scan(sources: Source[], options: ScanOptions = {}) {
  const { signal, onProgress } = options
  const list = sources.filter((s) => visiblePath(cleanPath(s.path)))
  if (list.length > fileLimit) throw new Error('The input exceeds 50,000 files.')
  const result: Material[] = new Array(list.length)
  let next = 0,
    completed = 0
  async function scanNext() {
    while (next < list.length) {
      const index = next++
      const source = list[index]
      signal?.throwIfAborted()
      try {
        result[index] = await material(source, signal)
      } catch (error) {
        signal?.throwIfAborted()
        throw new Error(
          source.path + ' — ' + (error instanceof Error ? error.message : 'Cannot read this file.'),
        )
      }
      completed++
      onProgress?.(completed, list.length, source.path)
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, list.length) }, scanNext))
  return mergeFiles([], result)
}

export async function unpack(blob: Blob): Promise<Source[]> {
  if (blob.size > archiveLimit) throw new Error('ZIP exceeds 256 MiB.')
  const entries = readZip(
    new Uint8Array(await blob.arrayBuffer()),
    {
      maxFiles: fileLimit,
      maxBytes: archiveLimit,
    },
    visiblePath,
  )
  return Object.entries(entries).map(([path, data]) => ({
    path: cleanPath(path),
    blob: new Blob([data]),
  }))
}

export function metadataOnly({ blob: _blob, ...asset }: Material): Asset {
  return asset
}

/** Re-read precisely the bytes being sent to the ZIP writer. */
export function loader(files: Material[]) {
  const byId = new Map(files.map((file) => [file.id, file]))
  return async (asset: Asset) => {
    const file = byId.get(asset.id)
    if (!file) throw new Error('File unavailable: ' + asset.path)
    const bytes = new Uint8Array(await file.blob.arrayBuffer())
    const { key } = await identify(new Blob([bytes]))
    if (key + ':' + asset.path !== asset.id || bytes.length !== asset.size) {
      throw new Error('File changed since import: ' + asset.path)
    }
    return bytes
  }
}

import { Inflate, ZipPassThrough } from 'fflate'

interface ZipLimits {
  maxFiles: number
  maxBytes: number
  maxEntryBytes?: number
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
const deviceName = /^(?:CON|PRN|AUX|NUL|CLOCK\$|CONIN\$|CONOUT\$|COM\d|LPT\d) *(?:\.|$)/i

function zipName(raw: Uint8Array): string {
  let name: string
  try {
    name = utf8.decode(raw).replaceAll('\\', '/')
  } catch {
    throw new Error('ZIP filenames must use UTF-8. Recreate the archive with Unicode names.')
  }
  const parts = name.replace(/\/$/, '').split('/')
  for (const part of parts) {
    const key = part.normalize('NFKC')
    if (!key || /[\p{Cc}\p{Cf}<>:"/\\|?*]|[.\s]$/u.test(key) || deviceName.test(key)) {
      throw new Error('Unsafe ZIP path. Use relative filenames without parent directories.')
    }
  }
  return name
}

// The central directory is untrusted. Stop on the first excess chunk, even for a
// DEFLATE stream whose real output is much larger than its advertised size.
function expand(packed: Uint8Array, size: number): Uint8Array<ArrayBuffer> {
  const output = new Uint8Array(size)
  let written = 0
  const stream = new Inflate((chunk) => {
    if (written + chunk.length > size) throw new Error('ZIP entry exceeds its declared size.')
    output.set(chunk, written)
    written += chunk.length
  })
  const step = 8192
  for (let i = 0; i < packed.length; i += step) {
    stream.push(packed.subarray(i, i + step), i + step >= packed.length)
  }
  if (written !== size) throw new Error('Incomplete ZIP entry.')
  return output
}

/** Single-volume ZIP with UTF-8 names, STORE or DEFLATE. No writes or path resolution on disk.
 * Validate the whole index before inflating any selected file. Directories and skipped files
 * count towards the limits. The caller separately limits the compressed input size.
 */
export function readZip(
  bytes: Uint8Array,
  limits: ZipLimits,
  include: (name: string) => boolean = () => true,
): Record<string, Uint8Array<ArrayBuffer>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const u16 = (i: number) => view.getUint16(i, true)
  const u32 = (i: number) => view.getUint32(i, true)
  const invalid = () => new Error('Invalid or incomplete ZIP archive.')
  let end = bytes.length - 22
  const lower = Math.max(0, end - 65535)
  while (end >= lower && (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)) {
    end--
  }
  if (end < lower) throw invalid()
  const count = u16(end + 10)
  const directory = u32(end + 16)
  if (u32(end + 4) || u16(end + 8) !== count || count === 65535 || directory === 0xffffffff) {
    throw new Error(
      'Multi-volume and ZIP64 archives are unsupported. Split the ZIP into smaller files.',
    )
  }
  if (directory + u32(end + 12) !== end) throw invalid()
  if (count > limits.maxFiles)
    throw new Error('ZIP exceeds the limit of ' + limits.maxFiles + ' entries.')

  const names = new Set<string>()
  const entries = []
  let total = 0
  let pos = directory
  for (let n = 0; n < count; n++) {
    if (pos + 46 > end || u32(pos) !== 0x02014b50) throw invalid()
    const flags = u16(pos + 8)
    const method = u16(pos + 10)
    const crc = u32(pos + 16)
    const packed = u32(pos + 20)
    const size = u32(pos + 24)
    const nameSize = u16(pos + 28)
    const local = u32(pos + 42)
    if (flags & 1) throw new Error('Encrypted ZIP archives are unsupported.')
    if (method !== 0 && method !== 8)
      throw new Error('Unsupported ZIP compression. Use STORE or DEFLATE.')
    if (u32(pos + 38) >>> 28 === 10) throw new Error('ZIP symbolic links are unsupported.')
    if (nameSize > 4096 || pos + 46 + nameSize > end || u16(pos + 34)) throw invalid()
    const raw = bytes.subarray(pos + 46, pos + 46 + nameSize)
    const name = zipName(raw)
    const key = name.replace(/\/$/, '').normalize('NFKC').toUpperCase()
    if (names.has(key)) throw new Error('Duplicate ZIP path "' + name + '".')
    names.add(key)
    total += size
    if (size > (limits.maxEntryBytes ?? limits.maxBytes) || total > limits.maxBytes) {
      throw new Error('ZIP exceeds the expanded size limit. Split it into smaller archives.')
    }

    // Some streaming writers set the data descriptor flag only on the local
    // header. Use the directory sizes in that case and compare all other flags.
    if (local + 30 > directory || u32(local) !== 0x04034b50) throw invalid()
    const localFlags = u16(local + 6)
    const start = local + 30 + nameSize + u16(local + 28)
    if (
      (localFlags ^ flags) & ~8 ||
      u16(local + 8) !== method ||
      u16(local + 26) !== nameSize ||
      start + packed > directory ||
      raw.some((v, i) => v !== bytes[local + 30 + i]) ||
      (!(localFlags & 8) &&
        (u32(local + 18) !== packed || u32(local + 22) !== size || u32(local + 14) !== crc)) ||
      (method === 0 ? packed !== size : !packed) ||
      (name.endsWith('/') && size)
    )
      throw invalid()
    entries.push({ name, local, start, packed, size, crc, method })
    pos += 46 + nameSize + u16(pos + 30) + u16(pos + 32)
  }
  if (pos !== end) throw invalid()
  entries.sort((a, b) => a.local - b.local)
  for (let i = 1; i < entries.length; i++) {
    if (entries[i].local < entries[i - 1].start + entries[i - 1].packed) throw invalid()
  }

  const files: Record<string, Uint8Array<ArrayBuffer>> = Object.create(null)
  for (const { name, start, packed, size, crc, method } of entries) {
    if (name.endsWith('/') || !include(name)) continue
    const raw = bytes.subarray(start, start + packed)
    const data = method === 0 ? new Uint8Array(raw) : expand(raw, size)
    const check = new ZipPassThrough(name)
    check.ondata = () => {}
    check.push(data, true)
    if (check.crc >>> 0 !== crc) throw new Error('ZIP checksum mismatch for "' + name + '".')
    files[name] = data
  }
  return files
}

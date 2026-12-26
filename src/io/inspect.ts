import type { Asset } from '../model.ts'

type Header = Pick<Asset, 'format' | 'width' | 'height'>
const dimensions = (format: string, width: number, height: number): Header =>
  width && height ? { format, width, height } : { format: 'unknown' }

/** Read stored pixel dimensions, not EXIF display orientation. Never decode a full image. */
export function inspect(bytes: Uint8Array): Header {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const length = bytes.length
  const is = (offset: number, signature: string) =>
    offset + signature.length <= length &&
    Array.from(signature).every((ch, i) => bytes[offset + i] === ch.charCodeAt(0))
  if (length >= 8 && is(0, '%PDF-') && /^\d\.\d$/.test(String.fromCharCode(...bytes.slice(5, 8)))) {
    return { format: 'pdf' }
  }
  if (length >= 33 && is(0, '\x89PNG\r\n\x1a\n') && view.getUint32(8) === 13 && is(12, 'IHDR')) {
    return dimensions('png', view.getUint32(16), view.getUint32(20))
  }
  if (length >= 13 && (is(0, 'GIF87a') || is(0, 'GIF89a'))) {
    return dimensions('gif', view.getUint16(6, true), view.getUint16(8, true))
  }
  if (length >= 25 && is(0, 'RIFF') && is(8, 'WEBP')) {
    if (length >= 30 && is(12, 'VP8X')) {
      const u24 = (i: number) => view.getUint16(i, true) + bytes[i + 2] * 65536
      return dimensions('webp', 1 + u24(24), 1 + u24(27))
    }
    if (is(12, 'VP8L') && bytes[20] === 0x2f) {
      const packed = view.getUint32(21, true)
      return dimensions('webp', 1 + (packed & 16383), 1 + ((packed >>> 14) & 16383))
    }
    if (length >= 30 && is(12, 'VP8 ') && is(23, '\x9d\x01\x2a')) {
      return dimensions('webp', view.getUint16(26, true) & 16383, view.getUint16(28, true) & 16383)
    }
  }
  if (length > 4 && is(0, '\xff\xd8\xff')) {
    let i = 2
    while (i + 4 <= length && bytes[i] === 255) {
      while (i < length && bytes[i] === 255) i++
      if (i + 3 > length) break
      const marker = bytes[i++]
      if (marker === 0xd9 || marker === 0xda || marker === 0) break
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue
      const size = view.getUint16(i)
      if (size < 2 || i + size > length) break
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker) && size >= 8) {
        return dimensions('jpeg', view.getUint16(i + 5), view.getUint16(i + 3))
      }
      i += size
    }
  }
  return { format: 'unknown' }
}

export function imageType(asset: Asset) {
  if (asset.format && ['jpeg', 'png', 'webp', 'gif'].includes(asset.format)) {
    if (!asset.width || !asset.height || asset.width * asset.height > 36_000_000) return
    return 'image/' + asset.format
  }
}

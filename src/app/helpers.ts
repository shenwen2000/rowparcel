import { DeliveryError } from '../io/delivery.ts'
import type { Asset, Language, Rule, Failure, Status } from '../model.ts'
import type { Source } from '../io/files.ts'

export type Translate = (english: string, chinese: string) => string
export const translate =
  (language: Language): Translate =>
  (en, zh) =>
    language === 'zh' ? zh : en
export const statuses: Status[] = ['ready', 'missing', 'review', 'invalid']
export function statusText(s: Status, t: Translate) {
  return {
    ready: t('Ready', '已齐件'),
    missing: t('Missing', '缺件'),
    review: t('Review', '待确认'),
    invalid: t('Invalid', '不合格'),
  }[s]
}
export function bytesLabel(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return +(bytes / 1024).toFixed(1) + ' KiB'
  return +(bytes / 1024 / 1024).toFixed(1) + ' MiB'
}
export function formatAsset(asset: Asset) {
  const pixels = asset.width && asset.height ? asset.width + ' × ' + asset.height + ' · ' : ''
  return pixels + bytesLabel(asset.size)
}
export function filename(path: string) {
  return path.substring(path.lastIndexOf('/') + 1)
}
export function ruleInfo(rule: Rule, t: Translate) {
  const number = rule.min === rule.max ? rule.min : rule.min + '–' + rule.max
  const formats = rule.extensions.length
    ? rule.extensions.join(', ').toUpperCase()
    : t('Any format', '任意格式')
  const dims =
    rule.minWidth || rule.minHeight
      ? ' · ≥ ' + (rule.minWidth || 1) + ' × ' + (rule.minHeight || 1) + ' px'
      : ''
  const size = rule.maxBytes ? ' · ≤ ' + bytesLabel(rule.maxBytes) : ''
  return number + ' × ' + formats + dims + size
}

export function problem(f: Failure, t: Translate) {
  return {
    signature: t('File header does not match the extension', '文件内容与扩展名不符'),
    empty: t('Empty file', '空文件'),
    extension: t('Wrong file type', '格式不符'),
    dimensions: t('Cannot read pixel dimensions', '无法读取像素尺寸'),
    resolution: t('Image is too small', '图片尺寸不足'),
    size: t('Exceeds the file size limit', '文件过大'),
  }[f]
}

export function errorText(e: unknown, lang: Language) {
  if (e instanceof DeliveryError) return e.localized(lang)
  if (e instanceof DOMException && e.name === 'NotReadableError')
    return translate(lang)(
      'A file has changed or is unavailable. Select the source again.',
      '文件已更改或无法读取，请重新选择。',
    )
  if (e instanceof SyntaxError)
    return translate(lang)(
      'Cannot read this JSON. Choose an exported RowParcel file.',
      '无法读取 JSON，请选择齐件导出的文件。',
    )
  const text = e instanceof Error ? e.message : String(e)
  if (lang === 'zh') {
    if (text.includes('Duplicate ID')) return '编号重复，每行必须有唯一编号。' + text
    if (text.includes('missing an ID')) return '编号不能为空。' + text
    if (text.includes('Invalid relative')) return '请检查文件路径。' + text
    if (text.includes('Backup exceeds 128 MiB'))
      return '完整备份超过 128 MiB，请保存不含文件的项目。'
    if (text.includes('256 MiB')) return 'ZIP 压缩包不能超过 256 MiB。'
    if (text.includes('expected') || text.includes('Expected a RowParcel'))
      return '请检查导入文件的格式。' + text
    if (text.includes('Empty table')) return '清单不能为空，请至少填写一行数据。'
  }
  return text
}

export function download(
  filename: string,
  body: string | Uint8Array | Blob,
  type = 'application/octet-stream',
) {
  const file =
    body instanceof Blob
      ? body
      : new Blob([typeof body === 'string' ? body : new Uint8Array(body)], { type })
  const anchor = document.createElement('a')
  anchor.href = URL.createObjectURL(file)
  anchor.download = filename.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_')
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(anchor.href), 60000)
}
export function saveJSON(filename: string, data: unknown) {
  download(filename, JSON.stringify(data, null, 2) + '\n', 'application/json')
}

export function chosenFiles(files: File[], folder: boolean): Source[] {
  return files.map((blob) => {
    const full = blob.webkitRelativePath || blob.name
    return { path: folder && full.includes('/') ? full.slice(full.indexOf('/') + 1) : full, blob }
  })
}

export async function droppedFiles(dt: DataTransfer): Promise<Source[]> {
  const files = Array.from(dt.files)
  const items = Array.from(dt.items).filter((i) => i.kind === 'file')
  const entries = items.map((item) => item.webkitGetAsEntry?.())
  if (!entries.length || entries.some((e) => !e)) return chosenFiles(files, false)
  const collected: Source[] = []
  async function visit(entry: FileSystemEntry, prefix: string, depth: number): Promise<void> {
    if (depth > 128 || collected.length >= 50000)
      throw new Error('Too many files or folders. Split the batch.')
    if (entry.isFile) {
      const blob = await new Promise<File>((ok, fail) =>
        (entry as FileSystemFileEntry).file(ok, fail),
      )
      collected.push({ path: prefix + entry.name, blob })
    } else if (entry.isDirectory) {
      const reader = (entry as FileSystemDirectoryEntry).createReader()
      const sub = depth === 0 && entries.length === 1 ? '' : prefix + entry.name + '/'
      while (true) {
        const batch = await new Promise<FileSystemEntry[]>((ok, fail) =>
          reader.readEntries(ok, fail),
        )
        if (!batch.length) break
        for (const child of batch) await visit(child, sub, depth + 1)
      }
    }
  }
  for (const entry of entries) if (entry) await visit(entry, '', 0)
  return collected
}

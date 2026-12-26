import { readZip } from '../io/zip.ts'
import type { Language } from '../model.ts'
import {
  isReplyTarget,
  replyBytesLimit,
  replyFileLimit,
  replyFormat,
  replyPath,
  safeReplyName,
} from './pack.ts'
import type { ReplyItem } from './types.ts'

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

/** Check the package structure here. The recipient separately verifies every slot
 * against the current project and inspects the files before allowing assignments.
 */
export async function unpackReply(input: Blob, lang: Language): Promise<ReplyItem[]> {
  const zh = lang === 'zh'
  const error = (en: string, chinese: string) => new Error(zh ? chinese : en)
  const badZip = () =>
    error(
      'Cannot read this return ZIP. Choose the original ZIP downloaded from the request form.',
      '无法读取回传包，请选择从补件页下载的原始 ZIP。',
    )
  const badManifest = () =>
    error(
      'The return manifest is invalid or incomplete. Ask the sender to export a new return ZIP.',
      '回传清单格式有误或内容不完整，请让发件人重新导出回传包。',
    )
  const mismatch = () =>
    error(
      'The files do not match the return manifest. Use a fresh export without changing the ZIP.',
      '回传文件与清单不符，请重新导出并保持 ZIP 内容不变。',
    )

  if (!(input instanceof Blob) || !Number.isSafeInteger(input.size) || input.size < 22)
    throw badZip()
  if (input.size > replyFormat.archiveLimit) {
    throw error(
      'Return ZIP exceeds 136 MiB. Send smaller batches.',
      '回传包超过 136 MiB，请分批提交。',
    )
  }
  let archive: Uint8Array
  try {
    archive = new Uint8Array(await input.arrayBuffer())
  } catch {
    throw badZip()
  }
  if (archive.length !== input.size) throw badZip()
  const read = (maxFiles: number, maxBytes: number, include: (path: string) => boolean) => {
    try {
      return readZip(archive, { maxFiles, maxBytes, maxEntryBytes: replyBytesLimit }, include)
    } catch {
      throw badZip()
    }
  }

  // Inspect only the manifest first. Backups and delivery ZIPs can contain large files.
  const paths = new Set<string>()
  const index = read(replyFileLimit + 1, replyBytesLimit + replyFormat.manifestLimit, (path) => {
    if (path === replyFormat.manifest) return true
    paths.add(path)
    return false
  })
  const metadata = index[replyFormat.manifest]
  if (!metadata) {
    if (paths.has('project.json')) {
      throw error(
        'This ZIP is a project backup. Choose the return ZIP from the request form.',
        '这是项目备份，请选择从补件页下载的回传包。',
      )
    }
    throw error(
      'This ZIP has no return manifest. Choose the return ZIP downloaded from a RowParcel request form.',
      '此 ZIP 缺少回传清单，请选择从齐件补件页下载的回传包。',
    )
  }
  if (!metadata.length || metadata.length > replyFormat.manifestLimit) throw badManifest()
  let manifest: unknown
  try {
    manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(metadata))
  } catch {
    throw badManifest()
  }
  if (
    !record(manifest) ||
    Object.keys(manifest).length !== 3 ||
    manifest.kind !== replyFormat.kind ||
    manifest.version !== replyFormat.version ||
    !Array.isArray(manifest.files) ||
    !manifest.files.length ||
    manifest.files.length > replyFileLimit
  )
    throw badManifest()

  if (paths.size !== manifest.files.length) throw mismatch()
  const targets = new Map<string, { entryId: string; ruleId: string }>()
  const list = manifest.files.map((item: unknown, index: number) => {
    if (!record(item) || Object.keys(item).length !== 4 || typeof item.path !== 'string')
      throw badManifest()
    const path = item.path
    if (!isReplyTarget(item)) throw badManifest()
    const { token, entryId, ruleId } = item
    const name = path.slice(path.lastIndexOf('/') + 1)
    if (!safeReplyName(name) || path !== replyPath(index, name) || !paths.delete(path))
      throw mismatch()
    const previous = targets.get(token)
    if (previous && (previous.entryId !== entryId || previous.ruleId !== ruleId))
      throw badManifest()
    targets.set(token, { entryId, ruleId })
    return { token, entryId, ruleId, path, name }
  })
  if (paths.size) throw mismatch()

  // The exact entry budget also excludes unlisted directory records. readZip checks
  // actual sizes and checksums for every extracted attachment.
  const files = read(
    list.length + 1,
    replyBytesLimit + metadata.length,
    (path) => path !== replyFormat.manifest,
  )
  return list.map(({ token, entryId, ruleId, name, path }) => {
    if (!files[path]?.length) throw mismatch()
    return { token, entryId, ruleId, name, blob: new Blob([files[path]]) }
  })
}

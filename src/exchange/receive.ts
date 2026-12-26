import { validate } from '../engine/index.ts'
import { material, mergeFiles, type Material, type ScanOptions } from '../io/files.ts'
import { fileLimit } from '../io/limits.ts'
import type { Audit, Cell, Decision, Entry, Failure, Language } from '../model.ts'
import { takeSnapshot, updateDecisions, type Project } from '../project.ts'
import { needFor, slotToken } from './sheets.ts'
import type { ReplyItem } from './types.ts'

interface Destination {
  cell: Cell
  entry: Entry
  token: string
  room: number
  replacing: string[]
}

export interface ReplyLine {
  file: Material
  destination: Destination
  blocked?: 'duplicate' | 'full' | 'conflict' | 'invalid' | 'previous'
  failures: Failure[]
}
export interface ReviewedReply {
  lines: ReplyLine[]
  recipient: string
  suggested: Set<number>
  lang: Language
  source: Project
  audit: Audit
}

export async function reviewReply(
  project: Project,
  audit: Audit,
  items: ReplyItem[],
  lang: Language,
  options: ScanOptions = {},
): Promise<ReviewedReply> {
  const zh = lang === 'zh'
  const stale = () =>
    new Error(
      zh
        ? '此回传包与当前批次、负责人或规则不符。请打开生成补件单时保存的项目。'
        : 'This reply does not match the batch, owner or rules. Open the project saved when the form was created.',
    )
  if (!items.length || !project.batchId) throw stale()
  const rows = new Map(audit.rows.map((row) => [row.entry.id, row]))
  const column = new Map(project.recipe.rules.map((r, i) => [r.id, i]))
  const destinations = new Map<Cell, Destination>()
  const existing = new Set(project.files.map((f) => f.id))
  const previous = new Map(project.decisions.map((d) => [d.assetId, d.target]))
  const seen = new Map<Cell, Set<string>>()
  const eligible = new Map<Destination, number[]>()
  const lines: ReplyLine[] = []
  let first: Entry | undefined
  for (const item of items) {
    options.signal?.throwIfAborted()
    const row = rows.get(item.entryId)
    const cell = row?.cells[column.get(item.ruleId) ?? -1]
    if (!row || !cell) throw stale()
    const entry = row.entry
    first ??= entry
    if (entry.owner !== first.owner || (!entry.owner && first.id !== entry.id)) throw stale()
    let destination = destinations.get(cell)
    if (!destination) {
      const token = await slotToken(project.batchId, entry, cell.rule)
      const room = needFor(entry, cell)?.count ?? 0
      destination = {
        entry,
        cell,
        token,
        room,
        replacing: cell.files.filter((f) => f.failures.length).map((f) => f.asset.id),
      }
      destinations.set(cell, destination)
      seen.set(cell, new Set(cell.files.map((f) => f.asset.id.slice(0, 64))))
    }
    if (item.token !== destination.token) throw stale()

    // Store the sender's leaf name under an application-owned directory. Never let a ZIP
    // choose a path or claim an existing file merely by reusing its name.
    const file = await material(
      { path: 'Replies/' + item.token.slice(0, 16) + '/' + item.name, blob: item.blob },
      options.signal,
    )
    const key = file.id.slice(0, 64)
    const previousTarget = previous.get(file.id)
    const failures = validate(file, cell.rule)
    const line: ReplyLine = { file, destination, failures }
    if (seen.get(cell)!.has(key)) line.blocked = 'duplicate'
    else if (
      existing.has(file.id) ||
      (previousTarget !== undefined &&
        (!previousTarget ||
          previousTarget.entryId !== entry.id ||
          previousTarget.ruleId !== cell.rule.id))
    )
      line.blocked = 'previous'
    else if (failures.length) line.blocked = 'invalid'
    else if (cell.status === 'review') line.blocked = 'conflict'
    else if (!destination.room) line.blocked = 'full'
    else {
      seen.get(cell)!.add(key)
      const ids = eligible.get(destination) ?? []
      ids.push(lines.length)
      eligible.set(destination, ids)
    }
    lines.push(line)
    options.onProgress?.(lines.length, items.length, item.name)
  }
  const suggested = new Set<number>()
  // If more versions arrived than are still needed, the sender cannot choose for the reviewer.
  for (const [destination, indices] of eligible) {
    if (indices.length <= destination.room) for (const i of indices) suggested.add(i)
  }
  return { lines, recipient: first!.owner || first!.id, suggested, lang, source: project, audit }
}

/** Build a single undoable edit. A reviewed reply can never overwrite another batch. */
export function acceptReply(
  current: Project,
  reply: ReviewedReply,
  selection: Set<number>,
): Project {
  const zh = reply.lang === 'zh'
  if (current !== reply.source || !selection.size)
    throw new Error(zh ? '请重新核对回传包。' : 'Review the reply again.')
  const incoming: Material[] = []
  const edits: Decision[] = []
  const byTarget = new Map<Destination, number>()
  for (const index of selection) {
    const line = reply.lines[index]
    if (!line || line.blocked) throw new Error(zh ? '该文件无法归位。' : 'Cannot use this file.')
    const { destination: d, file } = line
    const used = byTarget.get(d) ?? 0
    if (used >= d.room)
      throw new Error(zh ? '选中文件数超过所需份数。' : 'More files selected than needed.')
    if (d.replacing[used]) edits.push({ assetId: d.replacing[used], target: null })
    byTarget.set(d, used + 1)
    edits.push({ assetId: file.id, target: { entryId: d.entry.id, ruleId: d.cell.rule.id } })
    incoming.push(file)
  }
  const decisions = updateDecisions(current.decisions, edits)
  if (decisions.length > fileLimit || current.files.length + incoming.length > fileLimit)
    throw new Error(
      zh
        ? '合并后超出 50,000 份限制，请拆分批次。'
        : 'This would exceed the 50,000 file limit. Split the batch.',
    )
  return {
    ...current,
    decisions,
    files: mergeFiles(current.files, incoming),
    baseline: current.baseline ?? takeSnapshot(reply.audit),
  }
}

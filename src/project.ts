import { zipSync, strToU8, strFromU8, type Zippable } from 'fflate'
import { audit, checkEntries, checkRecipe } from './engine/index.ts'
import {
  archiveLimit,
  cleanPath,
  fileLimit,
  loader,
  metadataOnly,
  scan,
  tableLimit,
  type Material,
  type ScanOptions,
  type Source,
} from './io/files.ts'
import { readZip } from './io/zip.ts'
import type { Audit, Decision, Entry, Recipe, Status } from './model.ts'

export interface Snapshot {
  fileIds: string[]
  rows: { id: string; status: Status }[]
}

export interface Project {
  title: string
  /** Kept locally to associate replies with this batch. Absent from pre-0.2 saves. */
  batchId?: string
  recipe: Recipe
  entries: Entry[]
  decisions: Decision[]
  files: Material[]
  baseline?: Snapshot
}

export function evaluate(project: Project) {
  return audit(
    project.entries,
    project.recipe.rules,
    project.files.map(metadataOnly),
    project.decisions,
  )
}

export function takeSnapshot(result: Audit): Snapshot {
  return {
    fileIds: result.matches.map((m) => m.asset.id),
    rows: result.rows.map((row) => ({ id: row.entry.id, status: row.status })),
  }
}

/** Byte-equal content under multiple paths is worth looking at. Shared manuals can be valid. */
export function repeatedContent(result: Audit) {
  const byContent = new Map<string, Audit['matches']>()
  for (const match of result.matches) {
    if (match.source === 'ignored' || !match.asset.size) continue
    const digest = match.asset.id.slice(0, 64)
    if (match.asset.id[64] !== ':' || !/^[a-f0-9]{64}$/.test(digest)) continue
    const group = byContent.get(digest)
    if (group) group.push(match)
    else byContent.set(digest, [match])
  }
  return Array.from(byContent.values()).filter((group) => group.length > 1)
}

export function compare(previous: Snapshot, current: Audit) {
  const oldFiles = new Set(previous.fileIds)
  const currentFiles = new Set(current.matches.map((m) => m.asset.id))
  const oldRows = new Map(previous.rows.map((row) => [row.id, row.status]))
  return {
    added: [...currentFiles].filter((id) => !oldFiles.has(id)),
    removed: [...oldFiles].filter((id) => !currentFiles.has(id)),
    resolved: current.rows
      .filter(
        (row) =>
          oldRows.has(row.entry.id) &&
          oldRows.get(row.entry.id) !== 'ready' &&
          row.status === 'ready',
      )
      .map((row) => row.entry.id),
    regressed: current.rows
      .filter((row) => oldRows.get(row.entry.id) === 'ready' && row.status !== 'ready')
      .map((row) => row.entry.id),
  }
}

export function updateDecisions(current: Decision[], edits: Decision[], reset: string[] = []) {
  const next = new Map(current.map((d) => [d.assetId, d]))
  for (const id of reset) next.delete(id)
  for (const d of edits) next.set(d.assetId, d)
  return Array.from(next.values())
}

export function serialize(project: Project, result = evaluate(project)) {
  const { title, recipe, entries, decisions } = project
  const json = JSON.stringify(
    {
      kind: 'rowparcel',
      version: 1,
      batchId: project.batchId,
      title,
      recipe,
      entries,
      decisions,
      baseline: takeSnapshot(result),
    },
    null,
    2,
  )
  if (strToU8(json).length > tableLimit)
    throw new Error('The project metadata exceeds 16 MiB. Split the batch.')
  return json
}

function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function validateFileId(id: unknown): string {
  if (
    typeof id !== 'string' ||
    !/^[a-f0-9]{64}:/.test(id) ||
    cleanPath(id.slice(65)) !== id.slice(65)
  ) {
    throw new Error('Invalid file reference in project.')
  }
  return id
}

export function deserialize(text: string): Project {
  if (text.length > tableLimit) throw new Error('Project metadata exceeds the size limit.')
  const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''))
  if (
    !isObject(data) ||
    data.kind !== 'rowparcel' ||
    data.version !== 1 ||
    typeof data.title !== 'string' ||
    !data.title.trim() ||
    data.title.length > 120
  ) {
    throw new Error('Expected a RowParcel project (version 1).')
  }
  const batchId = data.batchId
  if (
    batchId !== undefined &&
    (typeof batchId !== 'string' ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(batchId))
  ) {
    throw new Error('Invalid batch ID in saved project.')
  }
  const entries = checkEntries(data.entries)
  const recipe = checkRecipe(data.recipe)
  const ids = new Set(entries.map((e) => e.id))
  const rules = new Set(recipe.rules.map((r) => r.id))
  if (!Array.isArray(data.decisions) || data.decisions.length > fileLimit)
    throw new Error('Invalid decisions.')
  const used = new Set<string>()
  const decisions: Decision[] = data.decisions.map((item: unknown) => {
    if (!isObject(item)) throw new Error('Invalid decision.')
    const assetId = validateFileId(item.assetId)
    if (used.has(assetId)) throw new Error('Duplicate decision.')
    used.add(assetId)
    const { target } = item
    if (target === null) return { assetId, target: null }
    if (
      !isObject(target) ||
      typeof target.entryId !== 'string' ||
      !ids.has(target.entryId) ||
      typeof target.ruleId !== 'string' ||
      !rules.has(target.ruleId)
    ) {
      throw new Error('Unknown assignment in saved project.')
    }
    return { assetId, target: { entryId: target.entryId, ruleId: target.ruleId } }
  })
  const snap = data.baseline
  if (
    !isObject(snap) ||
    !Array.isArray(snap.fileIds) ||
    snap.fileIds.length > fileLimit ||
    !Array.isArray(snap.rows) ||
    snap.rows.length !== entries.length
  )
    throw new Error('Invalid project snapshot.')
  const fileIds = snap.fileIds.map(validateFileId)
  if (new Set(fileIds).size !== fileIds.length) throw new Error('Duplicate file in snapshot.')
  const rows = snap.rows.map((row: unknown, i: number) => {
    if (
      !isObject(row) ||
      row.id !== entries[i].id ||
      typeof row.status !== 'string' ||
      !['ready', 'missing', 'invalid', 'review'].includes(row.status)
    )
      throw new Error('Invalid row in snapshot.')
    return { id: entries[i].id, status: row.status as Status }
  })
  return {
    title: data.title.trim(),
    batchId,
    recipe,
    entries,
    decisions,
    files: [],
    baseline: { fileIds, rows },
  }
}

export const backupLimit = 128 * 1024 * 1024
export async function backup(project: Project, options: ScanOptions = {}) {
  const original = strToU8(serialize(project))
  if (project.files.reduce((n, f) => n + f.size, original.length) > backupLimit) {
    throw new Error('Backup exceeds 128 MiB. Save a project without files instead.')
  }
  const files: Zippable = { 'project.json': original }
  const load = loader(project.files)
  let done = 0
  for (const file of project.files) {
    options.signal?.throwIfAborted()
    files['sources/' + done] = await load(file)
    done++
    options.onProgress?.(done, project.files.length, file.path)
  }
  return zipSync(files, { level: 0 })
}

export async function restore(input: Uint8Array, options: ScanOptions = {}): Promise<Project> {
  if (input.length > archiveLimit) throw new Error('Project is too large.')
  if (input[0] !== 80 || input[1] !== 75) {
    if (input.length > tableLimit) throw new Error('Project metadata exceeds 16 MiB.')
    return deserialize(strFromU8(input))
  }
  const contents = readZip(input, { maxFiles: fileLimit + 1, maxBytes: backupLimit })
  const manifest = contents['project.json']
  if (!manifest || manifest.byteLength > tableLimit)
    throw new Error('Missing or oversized project.json in backup.')
  const project = deserialize(strFromU8(manifest))
  const expected = project.baseline!.fileIds
  if (Object.keys(contents).length !== expected.length + 1)
    throw new Error('File count does not match this backup.')
  const sources: Source[] = expected.map((id, index) => {
    const bytes = contents['sources/' + index]
    if (!bytes) throw new Error('Missing file in backup.')
    return { path: id.slice(65), blob: new Blob([bytes]) }
  })
  project.files = await scan(sources, options)
  const actual = new Set(project.files.map((f) => f.id))
  if (actual.size !== expected.length || expected.some((id) => !actual.has(id)))
    throw new Error('File content does not match this backup.')
  return project
}

import type {
  Asset,
  Audit,
  Cell,
  Decision,
  Entry,
  Failure,
  Match,
  Row,
  Rule,
  Status,
} from '../model.ts'
import { createMatcher, splitPath } from './matcher.ts'
import { checkEntries, checkRules } from './schema.ts'

export { checkEntries, checkRecipe } from './schema.ts'

const signatures = new Map([
  ['jpg', 'jpeg'],
  ['jpeg', 'jpeg'],
  ['png', 'png'],
  ['webp', 'webp'],
  ['gif', 'gif'],
  ['pdf', 'pdf'],
])

/** Apply exactly the same checks to automatic matches and manual assignments. */
export function validate(asset: Asset, rule: Rule): Failure[] {
  const failures: Failure[] = []
  const { extension } = splitPath(asset.path)
  if (asset.size === 0) failures.push('empty')
  if (
    !Number.isSafeInteger(asset.size) ||
    asset.size < 0 ||
    (rule.maxBytes !== undefined && asset.size > rule.maxBytes)
  ) {
    failures.push('size')
  }
  if (rule.extensions.length && !rule.extensions.includes(extension)) failures.push('extension')
  const signature = signatures.get(extension)
  if (asset.format !== undefined && signature && asset.format !== signature)
    failures.push('signature')
  // Missing metadata must not allow an unreadable image through a pixel check.
  const width = asset.width ?? 0
  const height = asset.height ?? 0
  if (
    (rule.minWidth && (!Number.isSafeInteger(width) || width <= 0)) ||
    (rule.minHeight && (!Number.isSafeInteger(height) || height <= 0))
  ) {
    failures.push('dimensions')
  } else if (width < (rule.minWidth ?? 0) || height < (rule.minHeight ?? 0)) {
    failures.push('resolution')
  }
  return failures
}

function cellStatus(cell: Cell): Status {
  if (cell.candidates.length || cell.files.length > cell.rule.max) return 'review'
  if (cell.files.some((file) => file.failures.length)) return 'invalid'
  if (cell.files.length < cell.rule.min) return 'missing'
  return 'ready'
}

const priority: Record<Status, number> = { ready: 0, missing: 1, invalid: 2, review: 3 }

/**
 * Build an audit from metadata only. The matrix and the flat file list share
 * Match objects. Ambiguity never assigns a file to more than one cell.
 */
export function audit(
  entries: Entry[],
  rules: Rule[],
  assets: Asset[],
  decisions: Decision[] = [],
): Audit {
  if (entries.length * rules.length > 1_000_000) {
    throw new Error('The checklist exceeds 1,000,000 cells. Split the roster or use fewer rules.')
  }
  const roster = entries.length ? checkEntries(entries) : []
  const requirements = rules.length || roster.length ? checkRules(rules) : []
  const find = createMatcher(roster, requirements)
  const rows: Row[] = roster.map((entry) => ({
    entry,
    status: 'ready',
    cells: requirements.map((rule) => ({ rule, status: 'ready', files: [], candidates: [] })),
  }))
  const byEntry = new Map(rows.map((row) => [row.entry.id, row]))
  const byRule = new Map(requirements.map((rule, index) => [rule.id, index]))
  const overrides = new Map<string, Decision>()
  for (const decision of decisions) {
    if (overrides.has(decision.assetId))
      throw new Error(`Duplicate decision for file "${decision.assetId}".`)
    overrides.set(decision.assetId, decision)
  }

  // Bound the full cross product before allocating any candidate pairs. An
  // alias shared by a whole roster could otherwise exhaust the browser heap.
  let remainingCandidates = 1_000_000
  const seen = new Set<string>()
  const matches: Match[] = assets.map((asset) => {
    if (seen.has(asset.id)) throw new Error(`Duplicate file ID "${asset.id}".`)
    seen.add(asset.id)
    const match: Match = { asset, source: 'unmatched', targets: [], failures: [] }
    const decision = overrides.get(asset.id)
    if (decision) {
      if (decision.target === null) {
        match.source = 'ignored'
        return match
      }
      match.source = 'manual'
      match.targets.push({ ...decision.target })
    } else {
      const { entryIds, ruleIds } = find(asset.path)
      const count = entryIds.size * ruleIds.size
      if (!count) return match
      if (count > 1) {
        remainingCandidates -= count
        if (remainingCandidates < 0) {
          throw new Error(
            'Too many possible matches. Use more specific aliases or keywords, or split the batch.',
          )
        }
      }
      match.source = count === 1 ? 'auto' : 'ambiguous'
      for (const entryId of entryIds) {
        for (const ruleId of ruleIds) match.targets.push({ entryId, ruleId })
      }
    }
    for (const target of match.targets) {
      const row = byEntry.get(target.entryId)
      const column = byRule.get(target.ruleId)
      if (!row || column === undefined) {
        throw new Error(
          `The selected entry or rule for "${asset.path}" no longer exists. Reset that decision.`,
        )
      }
      const cell = row.cells[column]!
      if (match.source === 'ambiguous') {
        cell.candidates.push(match)
      } else {
        match.failures = validate(asset, cell.rule)
        cell.files.push(match)
      }
    }
    return match
  })

  const counts = { ready: 0, missing: 0, review: 0, invalid: 0 }
  for (const row of rows) {
    for (const cell of row.cells) {
      cell.status = cellStatus(cell)
      if (priority[cell.status] > priority[row.status]) row.status = cell.status
    }
    counts[row.status]++
  }
  return { rows, matches, counts }
}

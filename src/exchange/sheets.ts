import type { Audit, Cell, Entry, Language, Rule } from '../model.ts'
import type { RequestSheet, RequestSlot } from './types.ts'

export interface Need {
  entry: Entry
  rule: Rule
  count: number
  replacing: number
}

export function needFor(entry: Entry, cell: Cell): Need | undefined {
  // A reviewer should resolve competing versions and shared candidates before asking
  // a supplier for more files. Extra optional files never trigger a request.
  if (cell.status === 'ready' || cell.status === 'review') return
  const invalid = cell.files.filter((m) => m.failures.length).length
  const count = cell.rule.min - (cell.files.length - invalid)
  if (count <= 0) return
  return { entry, rule: cell.rule, count, replacing: invalid }
}

export function groupNeeds(audit: Audit) {
  const groups = new Map<string, Need[]>()
  for (const { entry, cells } of audit.rows) {
    for (const cell of cells) {
      const need = needFor(entry, cell)
      if (!need) continue
      const group = groups.get(entry.owner)
      if (group) group.push(need)
      else groups.set(entry.owner, [need])
    }
  }
  return groups
}

// Bind a reply to a batch, recipient, row and specification. Counts already received
// may change between partial returns. A token does not authenticate the person sending a ZIP.
export async function slotToken(batchId: string, entry: Entry, rule: Rule) {
  const payload = JSON.stringify([
    'rowparcel-slot-v1',
    batchId,
    entry.owner,
    entry.id,
    entry.name,
    rule.id,
    rule.name,
    rule.min,
    rule.max,
    rule.extensions,
    rule.minWidth,
    rule.minHeight,
    rule.maxBytes,
  ])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export const slotLimit = 1000

export async function makeSheet(
  batchId: string,
  selected: Need[],
  lang: Language,
  signal?: AbortSignal,
): Promise<RequestSheet> {
  const zh = lang === 'zh'
  const first = selected[0]?.entry
  if (!first || !batchId || selected.length > slotLimit) {
    throw new Error(
      zh ? '请为本批次选择 1 至 1,000 项。' : 'Select 1 to 1,000 requirements for this batch.',
    )
  }
  const slots: RequestSlot[] = []
  const seen = new Set<string>()
  let length = 0
  for (const { entry, rule, count, replacing } of selected) {
    signal?.throwIfAborted()
    if (entry.owner !== first.owner || (!first.owner && first.id !== entry.id)) {
      throw new Error(
        zh ? '一张补件单只能发给一个负责人。' : 'A request form must be for one owner only.',
      )
    }
    const token = await slotToken(batchId, entry, rule)
    if (seen.has(token)) throw new Error(zh ? '补件项重复。' : 'Duplicate requirement.')
    seen.add(token)
    // Explicit allowlist, never serialize a whole row, rule, audit or project here.
    const slot: RequestSlot = {
      token,
      entryId: entry.id,
      name: entry.name,
      ruleId: rule.id,
      label: rule.name,
      extensions: [...rule.extensions],
      minWidth: rule.minWidth,
      minHeight: rule.minHeight,
      maxBytes: rule.maxBytes,
      count,
      replacing,
    }
    length += JSON.stringify(slot).length
    if (length > 2_000_000)
      throw new Error(
        zh ? '补件单过大，请减少选中项。' : 'The form is too large. Select fewer items.',
      )
    slots.push(slot)
  }
  return { version: 1, owner: first.owner || first.id, lang, slots }
}

export function renderForm(template: string, sheet: RequestSheet) {
  // An HTML parser treats </script> in a JSON string as the end of the element.
  // Use callbacks so that replacement tokens in a caller's data are also literal.
  return template
    .replace('%%LANG%%', sheet.lang === 'zh' ? 'zh-Hans' : 'en')
    .replace('%%REQUEST%%', () => JSON.stringify(sheet).replaceAll('<', '\\u003c'))
}

export function sheetFilename(sheet: RequestSheet) {
  const label = Array.from(sheet.owner.normalize('NFKC').replace(/[\p{C}<>:"/\\|?*]/gu, '_'))
    .slice(0, 60)
    .join('')
  return 'RowParcel-' + label + '-' + sheet.slots[0].token.slice(0, 8) + '.html'
}

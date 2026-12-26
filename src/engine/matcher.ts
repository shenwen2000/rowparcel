import type { Entry, Rule } from '../model.ts'
import { fold } from './schema.ts'

/** The suffix is never evidence of an entry ID or keyword. */
export function splitPath(path: string): { stem: string; extension: string } {
  const base = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1
  const dot = path.lastIndexOf('.')
  if (dot <= base) return { stem: path, extension: '' }
  return { stem: path.slice(0, dot), extension: fold(path.slice(dot + 1)) }
}

// Keep runs of letters and digits intact (A1 != A10, 1 != 001). East Asian
// scripts can abut a code or keyword without a space, as in "A1主图".
// Separators are literal tokens, so AB-12, AB_12 and AB12 remain distinct.
const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const words = new RegExp('(?:(?!' + eastAsian.source + ')[\\p{L}\\p{N}\\p{M}])+|.', 'gsu')

function tokens(value: string): string[] {
  return fold(value).match(words) ?? []
}

function joined(sequence: string[], at: number): boolean {
  return (
    at > 0 &&
    at < sequence.length &&
    eastAsian.test(sequence[at - 1]!) &&
    eastAsian.test(sequence[at]!)
  )
}

interface Branch {
  depth: number
  children?: Map<string, Branch>
  entries?: Set<string>
  rules?: Set<string>
  fallback?: Branch
  output?: Branch
}

function advance(root: Branch, current: Branch, token: string): Branch {
  let branch: Branch | undefined = current
  while (branch) {
    const next = branch.children?.get(token)
    if (next) return next
    branch = branch.fallback
  }
  return root
}

// Aho–Corasick failure links avoid retrying every starting offset on long,
// repetitive paths. Output links retain shorter matching suffixes (including
// conflicting IDs), so a longer literal never silently wins an ambiguity.
function linkSuffixes(root: Branch) {
  const queue = [root]
  for (let i = 0; i < queue.length; i++) {
    const parent = queue[i]!
    if (!parent.children) continue
    for (const [token, child] of parent.children) {
      const fallback = parent.fallback ? advance(root, parent.fallback, token) : root
      child.fallback = fallback
      if (fallback.rules || fallback.entries) child.output = fallback
      else if (fallback.output) child.output = fallback.output
      if (child.children) queue.push(child)
    }
  }
}

/** Start and end are token offsets, with end exclusive. */
function walk(
  root: Branch,
  sequence: string[],
  hit: (branch: Branch, start: number, end: number) => void,
) {
  let state = root
  for (let i = 0; i < sequence.length; i++) {
    state = advance(root, state, sequence[i]!)
    for (let hitNode: Branch | undefined = state; hitNode; hitNode = hitNode.output) {
      if (hitNode.rules || hitNode.entries) hit(hitNode, i + 1 - hitNode.depth, i + 1)
    }
  }
}

/**
 * Index literal ID, alias and keyword sequences once per roster. Work for a file
 * then depends on its path and possible matches, not on the number of rows.
 */
export function createMatcher(entries: Entry[], rules: Rule[]) {
  const root: Branch = { depth: 0 }
  const unkeyed = rules.filter((rule) => rule.keywords.length === 0)
  let nodes = 0

  function insert(value: string, field: 'entries' | 'rules', id: string) {
    let branch = root
    for (const token of tokens(value)) {
      const children: Map<string, Branch> = (branch.children ??= new Map())
      let next = children.get(token)
      if (!next) {
        if (++nodes > 1_000_000) {
          throw new Error('The search index is too large. Shorten aliases or split the roster.')
        }
        next = { depth: branch.depth + 1 }
        children.set(token, next)
      }
      branch = next
    }
    const hits = (branch[field] ??= new Set())
    hits.add(id)
  }

  for (const entry of entries) {
    insert(entry.id, 'entries', entry.id)
    for (const alias of entry.aliases) insert(alias, 'entries', entry.id)
  }
  for (const rule of rules) {
    for (const keyword of rule.keywords) insert(keyword, 'rules', rule.id)
  }
  linkSuffixes(root)

  return (path: string) => {
    // Expand each shared alias only once, and only if a rule also matches.
    const groups = new Set<Set<string>>()
    const ruleIds = new Set<string>()
    const { stem, extension } = splitPath(path)
    // Directories are evidence too, but a literal never spans two components.
    for (const part of stem.split(/[\\/]/)) {
      const sequence = tokens(part)
      // A keyword can directly border a name. 张三主图 belongs to 张三, but
      // 张三丰主图 must not. Keywords themselves may occur in compounds.
      const starts = new Set<number>()
      const ends = new Set<number>()
      if (unkeyed.length !== rules.length && sequence.some((_, i) => joined(sequence, i))) {
        walk(root, sequence, (branch, start, end) => {
          if (branch.rules) {
            starts.add(start)
            ends.add(end)
          }
        })
      }
      walk(root, sequence, (branch, start, end) => {
        if (branch.rules) for (const id of branch.rules) ruleIds.add(id)
        if (!branch.entries) return
        if (joined(sequence, start) && !ends.has(start)) return
        if (joined(sequence, end) && !starts.has(end)) return
        groups.add(branch.entries)
      })
    }
    // A named cover in the wrong format is an invalid cover, even when
    // another rule accepts that extension. Never silently redirect it.
    if (!ruleIds.size) {
      for (const rule of unkeyed) {
        if (
          unkeyed.length === 1 ||
          !rule.extensions.length ||
          rule.extensions.includes(extension)
        ) {
          ruleIds.add(rule.id)
        }
      }
    }
    const entryIds = new Set<string>()
    if (ruleIds.size) {
      for (const group of groups) for (const id of group) entryIds.add(id)
    }
    return { entryIds, ruleIds }
  }
}

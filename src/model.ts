/** Portable types. The engine never reads file bodies and never writes to disk. */
export interface Entry {
  id: string
  name: string
  owner: string
  aliases: string[]
}
export interface Rule {
  id: string
  name: string
  /** Literal alternatives, empty for a type based on extension alone. */
  keywords: string[]
  /** Lower-case extensions without a leading dot, empty for any file. */
  extensions: string[]
  min: number
  max: number
  minWidth?: number
  minHeight?: number
  maxBytes?: number
}
export interface Recipe {
  version: 1
  name: string
  rules: Rule[]
}
export interface Asset {
  /** Unique ID, stable for this version of the file. */
  id: string
  path: string
  size: number
  width?: number
  height?: number
  /** Known signature (jpeg, png, webp, gif, pdf), 'unknown' if checked but unrecognized. */
  format?: string
}
export interface Target {
  entryId: string
  ruleId: string
}
export interface Decision {
  assetId: string
  /** Null means explicitly set aside. */
  target: Target | null
}
export type Status = 'ready' | 'missing' | 'review' | 'invalid'
export type Failure = 'empty' | 'size' | 'extension' | 'dimensions' | 'resolution' | 'signature'
export interface Match {
  asset: Asset
  source: 'auto' | 'manual' | 'ambiguous' | 'unmatched' | 'ignored'
  targets: Target[]
  failures: Failure[]
}
export interface Cell {
  rule: Rule
  status: Status
  /** Assigned files, including invalid files. */
  files: Match[]
  /** Possible files the user must resolve. */
  candidates: Match[]
}
export interface Row {
  entry: Entry
  status: Status
  cells: Cell[]
}
export interface Audit {
  rows: Row[]
  /** Exactly one result per input asset, including ignored and unassigned files. */
  matches: Match[]
  counts: Record<Status, number>
}
export type Language = 'en' | 'zh'
export interface Table {
  headers: string[]
  records: string[][]
}
export interface Columns {
  id: number
  name?: number
  owner?: number
  aliases?: number
}

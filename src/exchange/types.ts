import type { Language } from '../model.ts'

/** Public data sent to one owner. Do not add project objects, file paths, aliases or keywords here. */
export interface RequestSheet {
  version: 1
  owner: string
  lang: Language
  slots: RequestSlot[]
}

export interface RequestSlot {
  entryId: string
  name: string
  ruleId: string
  label: string
  token: string
  count: number
  replacing: number
  extensions: string[]
  minWidth?: number
  minHeight?: number
  maxBytes?: number
}

export interface ReplyItem {
  token: string
  entryId: string
  ruleId: string
  name: string
  blob: Blob
}

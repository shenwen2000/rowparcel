import type { Entry, Recipe, Rule } from '../model.ts'

/** Comparison keys only. Keep the roster's original casing and leading zeroes. */
export function fold(text: string): string {
  return text.normalize('NFKC').toLowerCase()
}

function object(input: unknown, at: string, fields: string[]): Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error(`${at} must be an object.`)
  }
  for (const key of Object.keys(input)) {
    if (!fields.includes(key)) throw new Error(`${at} has an unknown field "${key}".`)
  }
  return input as Record<string, unknown>
}

function text(input: unknown, at: string, allowBlank = false): string {
  if (typeof input !== 'string' || (!allowBlank && !input.trim())) {
    throw new Error(at + (allowBlank ? ' must be text.' : ' must be non-empty text.'))
  }
  return input.trim()
}

// A literal longer than an entire input path cannot be a useful search term.
// Bound it before splitting into individual punctuation or ideograph tokens.
function literal(input: unknown, at: string): string {
  const value = text(input, at)
  if (value.length > 4096) throw new Error(`${at} exceeds 4,096 characters.`)
  return value
}

function uniqueId(input: unknown, at: string, seen: Map<string, string>): string {
  const id = literal(input, at + '.id')
  const key = fold(id)
  const previous = seen.get(key)
  if (previous !== undefined) throw new Error(`Duplicate ID "${id}" in ${previous} and ${at}.`)
  seen.set(key, at)
  return id
}

function list(input: unknown, at: string): string[] {
  if (!Array.isArray(input)) throw new Error(`${at} must be an array of text values.`)
  return Array.from(input, (value, i) => literal(value, `${at}[${i}]`))
}

function integer(input: unknown, at: string, minimum = 1): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < minimum) {
    throw new Error(`${at} must be an integer of at least ${minimum}.`)
  }
  return input
}

/** Validate external data before matching. Never turn a numeric 1 into an ID "001". */
export function checkEntries(input: unknown): Entry[] {
  if (!Array.isArray(input) || input.length === 0)
    throw new Error('The roster must contain at least one entry.')
  const seen = new Map<string, string>()
  return Array.from(input, (item, i) => {
    const at = `entry ${i + 1}`
    const entry = object(item, at, ['id', 'name', 'owner', 'aliases'])
    return {
      id: uniqueId(entry.id, at, seen),
      name: text(entry.name, at + '.name', true),
      owner: text(entry.owner, at + '.owner', true),
      aliases: list(entry.aliases, at + '.aliases'),
    }
  })
}

export function checkRules(input: unknown): Rule[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 128) {
    throw new Error('A recipe must contain between 1 and 128 rules.')
  }
  const seen = new Map<string, string>()
  return Array.from(input, (item, i) => {
    const at = `rule ${i + 1}`
    const fields = object(item, at, [
      'id',
      'name',
      'keywords',
      'extensions',
      'min',
      'max',
      'minWidth',
      'minHeight',
      'maxBytes',
    ])
    const rule: Rule = {
      id: uniqueId(fields.id, at, seen),
      name: text(fields.name, at + '.name'),
      keywords: list(fields.keywords, at + '.keywords'),
      extensions: list(fields.extensions, at + '.extensions').map((value) => {
        const suffix = fold(value).replace(/^\./, '')
        if (!/^[\p{L}\p{N}][\p{L}\p{N}+_-]*$/u.test(suffix)) {
          throw new Error(
            `${at} has an invalid extension "${value}". Use a single suffix such as jpg.`,
          )
        }
        return suffix
      }),
      min: integer(fields.min, at + '.min', 0),
      max: integer(fields.max, at + '.max'),
    }
    if (rule.min > rule.max) throw new Error(at + '.min cannot exceed its max.')
    for (const field of ['minWidth', 'minHeight', 'maxBytes'] as const) {
      if (fields[field] !== undefined) rule[field] = integer(fields[field], at + '.' + field)
    }
    return rule
  })
}

export function checkRecipe(input: unknown): Recipe {
  const recipe = object(input, 'Recipe', ['version', 'name', 'rules'])
  if (recipe.version !== 1) throw new Error('Unsupported recipe version. Expected version 1.')
  return { version: 1, name: text(recipe.name, 'Recipe name'), rules: checkRules(recipe.rules) }
}

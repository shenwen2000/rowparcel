import type { Audit, Cell, Failure, Language, Match, Row, Rule, Status } from '../model.ts'

/** Quoting alone does not prevent spreadsheet formulas. Check compatibility forms too. */
function quote(text: string): string {
  const value = text.replaceAll('\0', '')
  const formula = /^[\s\p{Cc}\p{Cf}]*[=+\-@]|^[\t\r\n]/u.test(value.normalize('NFKC'))
  return '"' + (formula ? "'" : '') + value.replaceAll('"', '""') + '"'
}

function record(...fields: string[]) {
  return fields
}

function csv(rows: string[][]) {
  return '\uFEFF' + rows.map((row) => row.map(quote).join(',') + '\r\n').join('')
}

function specs(rule: Rule, lang: Language): string {
  const parts = []
  if (rule.extensions.length) parts.push(rule.extensions.join('/').toUpperCase())
  if (rule.minWidth && rule.minHeight) {
    parts.push(`≥ ${rule.minWidth} × ${rule.minHeight} px`)
  } else if (rule.minWidth) {
    parts.push((lang === 'zh' ? '宽度' : 'width') + ` ≥ ${rule.minWidth} px`)
  } else if (rule.minHeight) {
    parts.push((lang === 'zh' ? '高度' : 'height') + ` ≥ ${rule.minHeight} px`)
  }
  if (rule.maxBytes) {
    const n = rule.maxBytes
    if (n % 1048576 === 0) parts.push(`≤ ${n / 1048576} MiB`)
    else if (n % 1024 === 0) parts.push(`≤ ${n / 1024} KiB`)
    else parts.push(`≤ ${n} B`)
  }
  return parts.length ? ' (' + parts.join(' · ') + ')' : ''
}

const failureText: Record<Failure, Record<Language, string>> = {
  empty: { en: 'empty file', zh: '文件为空' },
  size: { en: 'invalid file size', zh: '文件大小不符合要求' },
  extension: { en: 'wrong extension', zh: '扩展名不符合要求' },
  dimensions: { en: 'unreadable image dimensions', zh: '无法读取图片尺寸' },
  resolution: { en: 'resolution too low', zh: '分辨率不足' },
  signature: { en: 'content does not match the extension', zh: '文件内容与扩展名不符' },
}

function failures(file: Match, lang: Language): string {
  const { width, height } = file.asset
  return file.failures
    .map((code) => {
      let message = failureText[code][lang]
      if (code === 'resolution' && width && height) message += ` (${width} × ${height} px)`
      return message
    })
    .join(lang === 'zh' ? '、' : ', ')
}

const issues = {
  missing: { en: 'Missing', zh: '缺件' },
  invalid: { en: 'Invalid file', zh: '规格错误' },
  excess: { en: 'Too many files', zh: '文件超额' },
  ambiguous: { en: 'Ambiguous match', zh: '归属待确认' },
  unmatched: { en: 'Unmatched', zh: '未匹配' },
}

type Task = { kind: keyof typeof issues; detail: string; files: Match[] }

function excess(cell: Cell, lang: Language): string {
  const count = cell.files.length
  const { min, max } = cell.rule
  if (min === max) {
    return lang === 'zh'
      ? `请从这 ${count} 份中选出 ${max} 份`
      : `choose ${max} of these ${count} files`
  }
  return lang === 'zh'
    ? `收到 ${count} 份，请确认保留哪些，最多 ${max} 份`
    : `choose up to ${max} of the ${count} files`
}

/** A cell may need several actions, even when only one status fits in the checklist. */
function tasks(cell: Cell, lang: Language): Task[] {
  const { files, candidates, rule } = cell
  const zh = lang === 'zh'
  const result: Task[] = []
  // Count replacements and pending candidates separately to avoid requesting a file twice.
  const missing = rule.min - files.length - candidates.length
  if (missing > 0) {
    const more = files.length || candidates.length ? 'more ' : ''
    const count = zh
      ? `还缺 ${missing} 份`
      : `send ${missing} ${more}file${missing === 1 ? '' : 's'}`
    result.push({ kind: 'missing', detail: count + specs(rule, lang), files: [] })
  }
  if (files.length > rule.max) {
    result.push({ kind: 'excess', detail: excess(cell, lang), files })
  }
  if (candidates.length) {
    const detail = zh
      ? '请确认以下文件是否属于此项'
      : candidates.length === 1
        ? 'confirm whether this file belongs here'
        : 'confirm which files belong here'
    result.push({ kind: 'ambiguous', detail, files: candidates })
  }
  const optional = files.length > rule.min
  for (const file of files) {
    if (!file.failures.length) continue
    const action = optional
      ? zh
        ? '如需保留，请替换文件，'
        : 'replace if needed · '
      : zh
        ? '请替换文件，'
        : 'replace this file · '
    result.push({
      kind: 'invalid',
      detail: action + failures(file, lang) + specs(rule, lang),
      files: [file],
    })
  }
  return result
}

export function issuesCsv(audit: Audit, lang: Language): string {
  return csv(issueRows(audit, lang))
}

export function issueRows(audit: Audit, lang: Language): string[][] {
  const zh = lang === 'zh'
  const lines = [
    zh
      ? record('编号', '名称', '负责人', '类别', '问题', '原始路径', '处理建议')
      : record('ID', 'Name', 'Owner', 'Requirement', 'Issue', 'Original path', 'Action'),
  ]
  for (const { entry, cells } of audit.rows) {
    for (const cell of cells) {
      if (cell.status === 'ready') continue
      for (const task of tasks(cell, lang)) {
        lines.push(
          record(
            entry.id,
            entry.name,
            entry.owner,
            cell.rule.name,
            issues[task.kind][lang],
            task.files.map((file) => file.asset.path).join(' | '),
            task.detail,
          ),
        )
      }
    }
  }
  for (const file of audit.matches) {
    if (file.source !== 'unmatched') continue
    const action = zh
      ? '请指定编号和类别，或忽略文件'
      : 'assign a row and requirement or set the file aside'
    lines.push(record('', '', '', '', issues.unmatched[lang], file.asset.path, action))
  }
  return lines
}

export const status: Record<Status, Record<Language, string>> = {
  ready: { en: 'Ready', zh: '齐件' },
  review: { en: 'Needs review', zh: '待确认' },
  missing: issues.missing,
  invalid: issues.invalid,
}

function heldReason(row: Row, lang: Language): string {
  const pending = row.cells.filter((cell) => cell.status !== 'ready')
  const list = pending.map((cell) => `${cell.rule.name} (${status[cell.status][lang]})`)
  return [lang === 'zh' ? '整行暂缓交付' : 'Row on hold', ...list].join(' · ')
}

/** One record per input, including ignored files and valid files on incomplete rows. */
export function buildManifest(
  audit: Audit,
  lang: Language,
  paths: ReadonlyMap<string, string>,
): string {
  return csv(manifestRows(audit, lang, paths))
}

export function manifestRows(
  audit: Audit,
  lang: Language,
  paths: ReadonlyMap<string, string>,
): string[][] {
  const zh = lang === 'zh'
  const lines = [
    zh
      ? record(
          '原始路径',
          '交付路径',
          '字节数',
          '编号',
          '名称',
          '负责人',
          '类别',
          '匹配方式',
          '未打包原因',
          '文件 ID',
        )
      : record(
          'Original path',
          'ZIP path',
          'Bytes',
          'ID',
          'Name',
          'Owner',
          'Requirement',
          'Match',
          'Exclusion reason',
          'File ID',
        ),
  ]
  const rows = new Map(audit.rows.map((row) => [row.entry.id, row]))
  const columns = new Map(audit.rows[0]?.cells.map((cell, i) => [cell.rule.id, i]))
  const held = new Map<Row, string>()
  const source = {
    auto: zh ? '自动' : 'Automatic',
    manual: zh ? '手动' : 'Manual',
    ignored: zh ? '已忽略' : 'Ignored',
    ambiguous: issues.ambiguous[lang],
    unmatched: issues.unmatched[lang],
  }
  for (const file of audit.matches) {
    const path = paths.get(file.asset.id) ?? ''
    const target = file.targets.length === 1 ? file.targets[0] : undefined
    const row = target && rows.get(target.entryId)
    const cell = target && row?.cells[columns.get(target.ruleId) ?? -1]
    let reason = ''
    if (!path) {
      if (file.source === 'ambiguous') {
        const list = file.targets.map(({ entryId, ruleId }) => {
          const rule = rows.get(entryId)?.cells[columns.get(ruleId) ?? -1]?.rule
          return entryId + ' / ' + (rule?.name ?? ruleId)
        })
        reason = [source.ambiguous, ...list].join(' · ')
      } else if (cell && row) {
        if (file.failures.length) reason = failures(file, lang) + specs(cell.rule, lang)
        else if (cell.files.length > cell.rule.max) reason = excess(cell, lang)
        else {
          if (!held.has(row)) held.set(row, heldReason(row, lang))
          reason = held.get(row)!
        }
      } else reason = source[file.source]
    }
    lines.push(
      record(
        file.asset.path,
        path,
        String(file.asset.size),
        row?.entry.id ?? '',
        row?.entry.name ?? '',
        row?.entry.owner ?? '',
        cell?.rule.name ?? '',
        source[file.source],
        reason,
        file.asset.id,
      ),
    )
  }
  return lines
}

function inline(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
}

/** Bind to rawOwner. The display name can be identical for unrelated suppliers. */
export function followUpGroups(
  audit: Audit,
  lang: Language,
): { owner: string; rawOwner: string; text: string }[] {
  const zh = lang === 'zh'
  const groups = new Map<string, string[]>()
  const pending = zh
    ? '我们正在内部核对文件归属，待确认的文件暂时无需补交。'
    : 'We’re checking file assignments internally. No need to resend files under review.'
  for (const { entry, cells, status } of audit.rows) {
    if (status === 'ready') continue
    const lines: string[] = []
    for (const cell of cells) {
      if (cell.status === 'ready') continue
      for (const task of tasks(cell, lang)) {
        const label = inline(cell.rule.name)
        // Candidate names can contain another supplier's ID or other private details.
        // Even the basename stays in the internal reports until assignment is resolved.
        if (task.kind === 'ambiguous') {
          lines.push(`  - ${label} — ${pending}`)
          continue
        }
        const names = task.files
          .filter(
            (file) =>
              (file.source === 'auto' || file.source === 'manual') &&
              file.targets.length === 1 &&
              file.targets[0].entryId === entry.id &&
              file.targets[0].ruleId === cell.rule.id,
          )
          .map((file) => inline(file.asset.path.split(/[\\/]/).pop()!))
        const list = names.length ? ' · ' + names.join(zh ? '、' : ', ') : ''
        lines.push(`  - ${label} — ${inline(task.detail)}${list}`)
      }
    }
    if (!lines.length) continue
    const items = groups.get(entry.owner) ?? []
    const label = [inline(entry.id), inline(entry.name)].filter(Boolean).join(' · ')
    items.push('• ' + label + '\n' + lines.join('\n'))
    groups.set(entry.owner, items)
  }
  return Array.from(groups, ([rawOwner, items]) => {
    const owner = inline(rawOwner)
    const start = zh
      ? (owner ? owner + '，' : '') + '你好！麻烦帮忙核对以下文件。'
      : (owner ? 'Hi ' + owner : 'Hello') + ', could you help with these files?'
    const thanks = zh ? '谢谢！' : 'Thank you!'
    return {
      owner: owner || (zh ? '未指定负责人' : 'Unassigned'),
      rawOwner,
      text: [start, items.join('\n'), thanks].join('\n\n'),
    }
  })
}

/** Copyable messages exclude the raw identity used to route owner-specific requests. */
export function reminders(audit: Audit, lang: Language): { owner: string; text: string }[] {
  return followUpGroups(audit, lang).map(({ owner, text }) => ({ owner, text }))
}

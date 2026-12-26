import { parseArgs } from 'node:util'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { openAsBlob } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createWriteStream } from 'node:fs'
import { checkEntries, checkRecipe } from '../engine/index.ts'
import { compare, evaluate, repeatedContent, restore, serialize, type Project } from '../project.ts'
import { type Language, type Audit } from '../model.ts'
import { template, templateNames, type TemplateName } from '../templates.ts'
import { parseTable, toEntries, guessColumns } from '../io/table.ts'
import { excelReport } from '../io/workbook.ts'
import { issuesCsv, manifestCsv, packDelivery, planDelivery, reminders } from '../io/delivery.ts'
import { loader, identify, scan, tableLimit, archiveLimit, type Material } from '../io/files.ts'
import { boundedFile, discover } from './input.ts'

const usage = `RowParcel • Offline file checks

  rowparcel init <new-folder>
  rowparcel check --list <roster.xlsx> --files <folder-or-zip> [options]
  rowparcel check --project <project.rowparcel.json> --files <folder-or-zip>
  rowparcel check --project <backup.rowparcel.zip>

Input
  --template <name>     catalog, portraits, course, receipts or single (default)
  --recipe <file>       Use an exported JSON rule set
  --id <header>         Choose the ID column by its exact name
  --name <header>       Choose the display name column
  --owner <header>      Choose the owner column
  --aliases <header>    Choose the column of aliases separated with |
  --lang en|zh          Report language (default en)
Output
  --out <new-folder>    Write issues, manifest, reminders, summary and project
  --pack                Also ZIP ready rows (requires --out, up to 256 MiB)
  --copy                Copy ready rows to a new directory (requires --out)
  --xlsx                Also create a four-sheet Excel report (requires --out)
  --json                Print a machine-readable summary
  --strict              Also fail on unmatched files
  --help, -h            Show help

Exits 0 for ready, 1 for unresolved rows, 2 for invalid input or I/O failure.
Nothing is written without --out or init. Existing output folders are refused.`

function flags(args: string[]) {
  const { values: o, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      list: { type: 'string' },
      files: { type: 'string' },
      recipe: { type: 'string' },
      template: { type: 'string' },
      project: { type: 'string' },
      out: { type: 'string' },
      lang: { type: 'string', default: 'en' },
      aliases: { type: 'string' },
      owner: { type: 'string' },
      name: { type: 'string' },
      id: { type: 'string' },
      json: { type: 'boolean' },
      strict: { type: 'boolean' },
      pack: { type: 'boolean' },
      copy: { type: 'boolean' },
      xlsx: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })
  return { o, positionals }
}
type Options = ReturnType<typeof flags>['o']
function within(parent: string, path: string) {
  const difference = relative(resolve(parent), resolve(path))
  return !isAbsolute(difference) && difference !== '..' && !difference.startsWith('..' + sep)
}
async function createFolder(path: string) {
  try {
    await mkdir(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST')
      throw new Error('Output folder already exists. Choose a new path.')
    throw error
  }
}

async function init(path: string, lang: Language) {
  await createFolder(path)
  await mkdir(join(path, 'files'))
  const sample = template('single', lang)
  sample.rules[0].extensions = ['txt', 'md']
  sample.rules[0].name = lang === 'zh' ? '简介' : 'Bio'
  const files = {
    'roster.csv':
      'ID,Name,Owner,Aliases\r\nA1,Amber,Lee,琥珀\r\nA10,Cedar,Rin,雪松\r\n0003,Moss,Lee,苔藓\r\n0004,River,Rin,河流\r\n',
    'rules.json': JSON.stringify(sample, null, 2) + '\n',
    'files/A1.txt': 'Amber — Final copy.\n',
    'files/A10-draft.txt': 'Cedar — first draft.\n',
    'files/A10-final.md': 'Cedar — final copy.\n',
    'files/河流.txt': 'River — final copy.\n',
    'files/orphan.txt': 'Moss — missing its ID.\n',
  }
  for (const [file, body] of Object.entries(files))
    await writeFile(join(path, file), body, { flag: 'wx' })
  console.log(
    'Created an example in ' +
      path +
      '. Try the following command from that folder.\n' +
      'rowparcel check --list roster.csv --files files --recipe rules.json --out review --pack',
  )
}

async function readProject(o: Options, lang: Language): Promise<Project> {
  if (!!o.list === !!o.project) throw new Error('Choose either --list or --project.')
  let project: Project
  if (o.project) {
    if (o.template || o.recipe || o.id || o.name || o.owner || o.aliases)
      throw new Error('A project already defines its rows and rules.')
    project = await restore(await boundedFile(o.project, archiveLimit))
    if (!o.files && !project.files.length) throw new Error('Reattach source files with --files.')
  } else {
    if (!o.files) throw new Error('Choose a folder or ZIP with --files.')
    if (o.recipe && o.template) throw new Error('Choose either --recipe or --template.')
    if (o.template && !templateNames.some((x) => x === o.template))
      throw new Error('Unknown template. Choose ' + templateNames.join(', ') + '.')
    const recipe = o.recipe
      ? checkRecipe(
          JSON.parse(
            (await boundedFile(o.recipe, tableLimit)).toString('utf8').replace(/^\uFEFF/, ''),
          ),
        )
      : template((o.template ?? 'single') as TemplateName, lang)
    const table = parseTable(await boundedFile(o.list!, tableLimit), o.list!)
    const columns = guessColumns(table.headers)
    for (const key of ['id', 'name', 'owner', 'aliases'] as const) {
      if (o[key] === undefined) continue
      const index = table.headers.indexOf(o[key])
      if (index < 0 || table.headers.lastIndexOf(o[key]) !== index)
        throw new Error('Missing or ambiguous column — ' + o[key])
      columns[key] = index
    }
    const entries = checkEntries(toEntries(table, columns))
    project = {
      title:
        basename(o.list!)
          .replace(/\.[^.]+$/, '')
          .slice(0, 120)
          .trim() || 'Checklist',
      recipe,
      entries,
      files: [],
      decisions: [],
    }
  }
  if (o.files) {
    const exclude = [o.project, o.list, o.recipe].filter((value): value is string => !!value)
    project.files = await scan(await discover(o.files, exclude))
  }
  return project
}

function summarize(result: Audit, project: Project) {
  const { rows, counts, matches } = result
  const changes = project.baseline ? compare(project.baseline, result) : undefined
  return {
    title: project.title,
    rows: rows.length,
    files: matches.length,
    ...counts,
    unmatched: matches.filter((m) => m.source === 'unmatched').length,
    ignored: matches.filter((m) => m.source === 'ignored').length,
    deliverable: planDelivery(result).length,
    repeatedContent: repeatedContent(result).map((group) => group.map((m) => m.asset.path)),
    ...(changes && {
      changes: {
        added: changes.added.length,
        removed: changes.removed.length,
        resolved: changes.resolved,
        regressed: changes.regressed,
      },
    }),
    problems: rows
      .filter((row) => row.status !== 'ready')
      .map((row) => ({
        id: row.entry.id,
        status: row.status,
        issues: row.cells
          .filter((c) => c.status !== 'ready')
          .map((c) => ({
            rule: c.rule.id,
            status: c.status,
            found: c.files.length,
            candidates: c.candidates.length,
            failures: c.files
              .filter((f) => f.failures.length)
              .map((m) => ({ file: m.asset.path, reasons: m.failures })),
          })),
      })),
  }
}

async function copyReady(out: string, files: Material[], result: Audit) {
  const byId = new Map(files.map((f) => [f.id, f]))
  const root = join(out, 'ready')
  await createFolder(root)
  for (const { asset, path } of planDelivery(result)) {
    const target = join(root, path)
    if (!within(root, target)) throw new Error('Invalid delivery path.')
    await mkdir(dirname(target), { recursive: true })
    const source = byId.get(asset.id)!
    await pipeline(Readable.from(source.blob.stream()), createWriteStream(target, { flags: 'wx' }))
    const { key } = await identify(await openAsBlob(target))
    if (key + ':' + asset.path !== asset.id)
      throw new Error('Copy differs from input. Discard the output folder and retry.')
  }
}

export async function run(args: string[]) {
  const { o, positionals } = flags(args)
  if (o.help || !args.length) {
    console.log(usage)
    return 0
  }
  if (o.version) {
    console.log('0.1.0')
    return 0
  }
  if (o.lang !== 'zh' && o.lang !== 'en') throw new Error('Use --lang en or --lang zh.')
  const lang = o.lang
  if (positionals[0] === 'init' && positionals.length === 2) {
    await init(positionals[1], lang)
    return 0
  }
  if (positionals.length !== 1 || positionals[0] !== 'check')
    throw new Error('Expected check or init. Run with --help.')
  if (!o.out && (o.pack || o.copy || o.xlsx))
    throw new Error('--pack, --copy and --xlsx require --out.')
  if (o.out && o.files && within(o.files, o.out))
    throw new Error('Choose an output folder outside the input tree.')
  const project = await readProject(o, lang)
  const result = evaluate(project)
  const summary = summarize(result, project)
  if (o.out) {
    const out = o.out
    const report = serialize(project, result)
    const workbook = o.xlsx ? excelReport(result, lang) : null
    const packed =
      o.pack && summary.deliverable ? await packDelivery(result, loader(project.files)) : null
    await createFolder(out)
    const write = (path: string, body: string | Uint8Array) =>
      writeFile(join(out, path), body, { flag: 'wx' })
    await write('issues.csv', issuesCsv(result, lang))
    await write('manifest.csv', manifestCsv(result, lang))
    await write(
      'requests.txt',
      reminders(result, lang)
        .map((r) => r.text)
        .join('\n\n'),
    )
    await write('project.rowparcel.json', report)
    if (workbook) await write('report.xlsx', workbook)
    if (packed) await write('ready.zip', packed)
    if (o.copy && summary.deliverable) await copyReady(out, project.files, result)
    await write('summary.json', JSON.stringify(summary, null, 2) + '\n')
  }
  if (o.json) console.log(JSON.stringify(summary, null, 2))
  else {
    const { ready, rows, missing, review, invalid, unmatched, deliverable } = summary
    console.log(
      lang === 'en'
        ? `${ready}/${rows} ready  ·  ${missing} missing  ·  ${review} to review  ·  ${invalid} invalid  ·  ${unmatched} unmatched files`
        : `${ready}/${rows} 已齐  ·  ${missing} 缺件  ·  ${review} 待确认  ·  ${invalid} 不合格  ·  ${unmatched} 未匹配文件`,
    )
    if (summary.changes)
      console.log(
        `+${summary.changes.added} files / -${summary.changes.removed} files · ${summary.changes.resolved.length} resolved · ${summary.changes.regressed.length} regressed`,
      )
    if (summary.repeatedContent.length)
      console.log(
        summary.repeatedContent.length +
          (lang === 'zh'
            ? ' 组重复内容，请在 JSON 报告中核对。'
            : ' repeated content groups. Review the JSON report.'),
      )
    for (const problem of summary.problems.slice(0, 12))
      console.log(
        JSON.stringify(problem.id) +
          '  ' +
          problem.issues.map((i) => JSON.stringify(i.rule) + ' (' + i.status + ')').join(', '),
      )
    if (summary.problems.length > 12)
      console.log('… ' + (summary.problems.length - 12) + ' more. Use --json for details.')
    if (o.out) console.log('→ ' + o.out)
    if ((o.pack || o.copy) && !deliverable)
      console.log('No complete files to deliver. Only reports were written.')
  }
  return summary.ready < summary.rows || (o.strict && summary.unmatched > 0) ? 1 : 0
}

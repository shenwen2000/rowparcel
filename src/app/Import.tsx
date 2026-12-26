import { useMemo, useRef, useState, type DragEvent } from 'react'
import {
  ArrowRight,
  Check,
  ClipboardPaste,
  Download,
  FileArchive,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  FolderPlus,
  Plus,
  Upload,
  X,
} from 'lucide-react'
import type { Columns, Recipe, Table, Target } from '../model.ts'
import { checkEntries, checkRecipe } from '../engine/index.ts'
import { sampleCSV, template, templateNames, type TemplateName } from '../templates.ts'
import { guessColumns, parseDelimited, parseTable, toEntries } from '../io/table.ts'
import { archiveLimit, mergeFiles, scan, tableLimit, unpack, type Source } from '../io/files.ts'
import { takeSnapshot, updateDecisions } from '../project.ts'
import { Modal, useDesk } from './desk.tsx'
import { useReply } from './Exchange.tsx'
import { bytesLabel, chosenFiles, download, droppedFiles, errorText, ruleInfo } from './helpers.ts'

async function readSmall(file: Blob) {
  if (file.size > tableLimit) throw new Error('Maximum table size is 16 MiB.')
  return new Uint8Array(await file.arrayBuffer())
}

export function TemplatePicker({
  value,
  onChange,
}: {
  value: Recipe
  onChange: (v: Recipe) => void
}) {
  const { lang, t, fail } = useDesk()
  const [choice, setChoice] = useState<TemplateName | 'custom'>(
    () =>
      templateNames.find(
        (name) => JSON.stringify(template(name, lang)) === JSON.stringify(value),
      ) ?? 'custom',
  )
  const picker = useRef<HTMLInputElement>(null)
  return (
    <div className="template-picker">
      <div className="field-row">
        <label className="field grow">
          {t('Requirement template', '验收模板')}
          <select
            value={choice}
            onChange={(e) => {
              const n = e.target.value as TemplateName
              setChoice(n)
              onChange(template(n, lang))
            }}
          >
            {choice === 'custom' && <option value="custom">{value.name}</option>}
            {templateNames.map((n) => (
              <option value={n} key={n}>
                {template(n, lang).name}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" onClick={() => picker.current?.click()}>
          <Upload />
          {t('Load rules', '导入规则')}
        </button>
      </div>
      <input
        type="file"
        ref={picker}
        hidden
        accept=".json"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          try {
            const recipe = checkRecipe(JSON.parse(new TextDecoder().decode(await readSmall(f))))
            setChoice('custom')
            onChange(recipe)
          } catch (e) {
            fail(e)
          }
        }}
      />
      <div className="rule-summary">
        {value.rules.map((rule) => (
          <span key={rule.id} title={ruleInfo(rule, t)}>
            {rule.name} × {rule.min === rule.max ? rule.min : rule.min + '–' + rule.max}
          </span>
        ))}
      </div>
    </div>
  )
}

export function ListImport({ replace }: { replace: boolean }) {
  const { t, lang, show, project, start, change } = useDesk()
  const close = () => show(null)
  const input = useRef<HTMLInputElement>(null)
  const [recipe, setRecipe] = useState(() => (replace ? project.recipe : template('single', lang)))
  const [title, setTitle] = useState(replace ? project.title : '')
  const [table, setTable] = useState<Table | null>(null)
  const [columns, setColumns] = useState<Columns>({ id: 0 })
  const [text, setText] = useState('')
  const [paste, setPaste] = useState(false)
  const [reason, setReason] = useState('')
  const [hover, setHover] = useState(false)
  const [pending, setPending] = useState(false)
  const [source, setSource] = useState('')
  const setList = (table: Table, label: string) => {
    setTable(table)
    setColumns(guessColumns(table.headers))
    setSource(label)
    setReason('')
  }
  const read = async (f?: File) => {
    if (!f) return
    setPending(true)
    try {
      const table = parseTable(await readSmall(f), f.name)
      if (!title) setTitle(f.name.replace(/\.[^.]+$/, '').slice(0, 120))
      setList(table, f.name)
    } catch (e) {
      setReason(errorText(e, lang))
    } finally {
      setPending(false)
    }
  }
  const convert = () => {
    try {
      setList(parseDelimited(text), t('Pasted list', '粘贴清单'))
    } catch (e) {
      setReason(errorText(e, lang))
    }
  }
  const commit = () => {
    if (!table) return
    try {
      const entries = checkEntries(toEntries(table, columns))
      const next = {
        title: title.trim() || t('My checklist', '我的清单'),
        batchId: crypto.randomUUID(),
        recipe,
        entries,
        files: replace ? project.files : [],
        decisions: [],
      }
      if (replace) {
        change(next, t('List replaced', '已替换清单'), true)
        close()
      } else start(next)
    } catch (e) {
      setReason(errorText(e, lang))
    }
  }
  const labels = {
    id: t('Unique ID *', '唯一编号 *'),
    name: t('Name', '名称'),
    owner: t('Owner', '负责人'),
    aliases: t('Aliases', '别名'),
  }
  return (
    <Modal
      title={replace ? t('Replace list', '替换清单') : t('New project', '新建项目')}
      onClose={close}
      size="wide"
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('Cancel', '取消')}
          </button>
          {table ? (
            <button className="btn primary" onClick={commit}>
              {replace ? t('Replace list', '替换清单') : t('Create project', '创建项目')}
              <ArrowRight />
            </button>
          ) : paste ? (
            <button className="btn primary" onClick={convert} disabled={!text.trim()}>
              {t('Preview list', '预览清单')}
              <ArrowRight />
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={pending}
              onClick={() => input.current?.click()}
            >
              <FileSpreadsheet />
              {t('Select list', '选择清单')}
            </button>
          )}
        </>
      }
    >
      <input
        ref={input}
        type="file"
        hidden
        accept=".xlsx,.csv,.tsv,.txt"
        onChange={(e) => {
          void read(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {!table ? (
        <>
          <p>
            {t(
              'Start with one row per item. Give each row a unique code used in filenames or folder names.',
              '清单里每个项目占一行。每行需要一个唯一编号，供文件名或文件夹名匹配。',
            )}
          </p>
          {!paste ? (
            <button
              className={'drop-zone' + (hover ? ' over' : '')}
              onClick={() => input.current?.click()}
              onDragOver={(e) => {
                e.preventDefault()
                setHover(true)
              }}
              onDragLeave={() => setHover(false)}
              onDrop={(e) => {
                e.preventDefault()
                setHover(false)
                void read(e.dataTransfer.files[0])
              }}
            >
              <FileSpreadsheet />
              <strong>
                {pending
                  ? t('Reading…', '正在读取…')
                  : t('Drop your spreadsheet here', '将清单拖到这里')}
              </strong>
              <span>XLSX · CSV · TSV · TXT · 16 MiB</span>
            </button>
          ) : (
            <label className="field">
              {t(
                'Paste a table with headers or one ID per line',
                '粘贴含表头的表格，或每行一个编号',
              )}
              <textarea
                autoFocus
                value={text}
                rows={7}
                onChange={(e) => setText(e.target.value)}
                placeholder={sampleCSV}
              />
            </label>
          )}
          <div className="split-line">
            <button
              className="link"
              onClick={() => {
                setPaste(!paste)
                setReason('')
              }}
            >
              {paste ? <FileSpreadsheet /> : <ClipboardPaste />}
              {paste ? t('Choose file instead', '切换至选择文件') : t('Paste a list', '粘贴清单')}
            </button>
            <button
              className="link"
              onClick={() =>
                download('rowparcel-template.csv', '\uFEFF' + sampleCSV, 'text/csv;charset=utf-8')
              }
            >
              <Download />
              {t('Example CSV', '下载 CSV 样例')}
            </button>
          </div>
          <p className="dim">
            {t(
              'Excel uses the first worksheet. Choose a template after previewing the list.',
              'Excel 仅读取第一张工作表。预览清单后可选择验收模板。',
            )}
          </p>
        </>
      ) : (
        <>
          <div className="split-line">
            <strong className="wrap">
              {source} · {table.records.length} {t('rows', '行')}
            </strong>
            <button
              className="link"
              onClick={() => {
                setTable(null)
                setReason('')
              }}
            >
              {t('Change list', '重新选择')}
            </button>
          </div>
          <label className="field">
            {t('Project name', '项目名称')}
            <input
              maxLength={120}
              value={title}
              placeholder={t('My checklist', '我的清单')}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <div className="column-picker">
            {(['id', 'name', 'owner', 'aliases'] as const).map((key) => (
              <label className="field" key={key}>
                {labels[key]}
                <select
                  value={columns[key] ?? ''}
                  onChange={(e) =>
                    setColumns({
                      ...columns,
                      [key]: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                >
                  {key !== 'id' && <option value="">{t('Skip', '跳过')}</option>}
                  {table.headers.map((name, i) => (
                    <option value={i} key={i}>
                      {i + 1}. {name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <div className="table-scroll table-shell">
            <table className="tiny-table">
              <thead>
                <tr>
                  {Object.values(labels).map((name) => (
                    <th key={name}>{name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.records.slice(0, 3).map((record, i) => (
                  <tr key={i}>
                    {(['id', 'name', 'owner', 'aliases'] as const).map((key) => (
                      <td key={key}>{record[columns[key] ?? -1] || '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="dim">
            {t(
              'IDs and aliases are matched literally. Separate aliases with |. Names and owners are for display.',
              '按编号和别名匹配。多个别名用 | 隔开。名称和负责人仅供显示。',
            )}
          </p>
          {!replace && <TemplatePicker value={recipe} onChange={setRecipe} />}
          {replace && (
            <p className="warning">
              {t(
                'Replaces every row and clears assignments. Source files stay attached.',
                '会替换所有行并清除手动归属，已导入的文件会保留。',
              )}
            </p>
          )}
        </>
      )}
      {reason && (
        <p role="alert" className="error-box">
          {reason}
        </p>
      )}
    </Modal>
  )
}

export function AddFiles({ target, sources: initial }: { target?: Target; sources?: Source[] }) {
  const { t, project, result, show, change, fail, perform, rows, demo } = useDesk()
  const openReply = useReply()
  const [sources, setSources] = useState<Source[]>(initial ?? [])
  const [mode, setMode] = useState<'merge' | 'replace'>('merge')
  const [extract, setExtract] = useState(false)
  const [useAsArchive, setUseAsArchive] = useState(false)
  const [hover, setHover] = useState(false)
  const [loading, setLoading] = useState(false)
  const pickFiles = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)
  const zip = useRef<HTMLInputElement>(null)
  const singleZip = sources.length === 1 && sources[0].path.toLowerCase().endsWith('.zip')
  const looksLikeReply =
    !target &&
    singleZip &&
    /(?:^|\/)RowParcel-.*-[a-f0-9]{8}-reply(?: ?\(\d+\))?\.zip$/i.test(sources[0].path)
  const replyArchive = looksLikeReply && !useAsArchive
  const total = useMemo(() => sources.reduce((n, s) => n + s.blob.size, 0), [sources])
  const close = () => show(null)
  const drop = async (e: DragEvent) => {
    e.preventDefault()
    setHover(false)
    setLoading(true)
    try {
      setSources(await droppedFiles(e.dataTransfer))
      setUseAsArchive(false)
      setExtract(false)
    } catch (e) {
      fail(e)
    } finally {
      setLoading(false)
    }
  }
  const choose = (files: FileList | null, directory: boolean, zip = false) => {
    if (!files?.length) return
    setSources(chosenFiles(Array.from(files), directory))
    setUseAsArchive(false)
    setExtract(zip)
  }
  const submit = () =>
    perform(t('Checking files', '正在核对文件'), async (options) => {
      if (singleZip && extract && sources[0].blob.size > archiveLimit)
        throw new Error('ZIP exceeds 256 MiB.')
      const expanded = singleZip && extract ? await unpack(sources[0].blob) : sources
      if (singleZip && extract && expanded.some((f) => f.path === 'rowparcel-return.json')) {
        throw new Error(
          t(
            'This is a reply. Use “Import reply ZIP” under Follow-ups to keep the assignments.',
            '这是回传包。请打开「补件文案」并选择「导入回传 ZIP」以保留文件归属。',
          ),
        )
      }
      const incoming = await scan(expanded, options)
      if (!incoming.length)
        throw new Error(
          t('No visible files. Select a non-empty folder.', '没有可读取的文件，请选择非空文件夹。'),
        )
      const previous = mode === 'replace' ? [] : project.files
      const files = mergeFiles(previous, incoming)
      const decisions = target
        ? updateDecisions(
            project.decisions,
            incoming.map((f) => ({ assetId: f.id, target })),
          )
        : project.decisions
      options.signal?.throwIfAborted()
      const baseline = project.baseline ?? (project.files.length ? takeSnapshot(result) : undefined)
      const added = files.length - previous.length
      const label = target
        ? t('Files assigned', '已指定文件归属')
        : mode === 'replace'
          ? t('Batch replaced', '已替换文件批次')
          : t(
              `${added} added · ${incoming.length - added} already present`,
              `新增 ${added} 份，跳过 ${incoming.length - added} 份已存在文件`,
            )
      change({ ...project, files, decisions, baseline }, label)
      close()
    })
  const row = target && rows.get(target.entryId)
  return (
    <Modal
      title={target ? t('Add to this requirement', '添加到指定类别') : t('Add files', '添加文件')}
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('Cancel', '取消')}
          </button>
          <button
            className="btn primary"
            onClick={replyArchive ? () => openReply(sources[0].blob) : submit}
            disabled={!sources.length || loading}
          >
            <Check />
            {replyArchive
              ? t('Review reply', '核对回传包')
              : target
                ? t('Assign here', '归到这里')
                : t('Check files', '开始核对')}
          </button>
        </>
      }
    >
      <input
        type="file"
        ref={pickFiles}
        hidden
        multiple
        onChange={(e) => {
          choose(e.target.files, false)
          e.target.value = ''
        }}
      />
      <input
        type="file"
        ref={folder}
        hidden
        multiple
        {...{ webkitdirectory: '' }}
        onChange={(e) => {
          choose(e.target.files, true)
          e.target.value = ''
        }}
      />
      <input
        type="file"
        ref={zip}
        hidden
        accept=".zip"
        onChange={(e) => {
          choose(e.target.files, false, true)
          e.target.value = ''
        }}
      />
      {demo && (
        <div className="warning">
          {t(
            'This batch contains sample products. For your own files, start with your spreadsheet.',
            '当前是示例商品。处理自己的文件，请先新建项目并导入清单。',
          )}{' '}
          <button className="link" onClick={() => show({ kind: 'new' })}>
            {t('New project', '新建项目')} <ArrowRight />
          </button>
        </div>
      )}
      {target ? (
        <p>
          <strong>
            {row?.entry.id} · {row?.entry.name} →{' '}
            {row?.cells.find((c) => c.rule.id === target.ruleId)?.rule.name}
          </strong>
          <br />
          {t(
            'Every file you add here is assigned to this cell.',
            '这里添加的每份文件都会归入此格。',
          )}
        </p>
      ) : (
        <p>
          {t(
            'Include the row ID or alias in each filename or folder. Hidden files are skipped.',
            '文件名或文件夹名应包含清单编号或别名，隐藏文件会被跳过。',
          )}
        </p>
      )}
      {sources.length ? (
        <div className="selection-box">
          <div className="split-line">
            <strong>
              {sources.length} {t('selected', '份已选')} · {bytesLabel(total)}
            </strong>
            <button
              className="icon"
              aria-label={t('Choose again', '重新选择')}
              onClick={() => setSources([])}
            >
              <X />
            </button>
          </div>
          {sources.slice(0, 4).map((s, i) => (
            <small key={i}>{s.path}</small>
          ))}
          {sources.length > 4 && <small>…</small>}
        </div>
      ) : (
        <>
          <button
            className={'drop-zone' + (hover ? ' over' : '')}
            onClick={() => pickFiles.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setHover(true)
            }}
            onDragLeave={() => setHover(false)}
            onDrop={drop}
          >
            <FolderPlus />
            <strong>
              {loading
                ? t('Reading folder…', '正在读取文件夹…')
                : t('Drop files or a folder', '拖入文件或文件夹')}
            </strong>
            <span>{t('Processed on this device', '仅在本机处理')}</span>
          </button>
          <div className="file-options">
            <button className="btn" onClick={() => pickFiles.current?.click()}>
              <FilePlus2 />
              {t('Files', '文件')}
            </button>
            <button className="btn" onClick={() => folder.current?.click()}>
              <FolderOpen />
              {t('Folder', '文件夹')}
            </button>
            <button className="btn" onClick={() => zip.current?.click()}>
              <FileArchive />
              {t('Unpack ZIP', '解压 ZIP')}
            </button>
          </div>
        </>
      )}
      {looksLikeReply && (
        <label className="check-label">
          <input
            type="checkbox"
            checked={replyArchive}
            onChange={(e) => setUseAsArchive(!e.target.checked)}
          />
          {t('Review as a RowParcel reply', '按齐件回传包核对')}
        </label>
      )}
      {singleZip && !replyArchive && (
        <label className="check-label">
          <input type="checkbox" checked={extract} onChange={(e) => setExtract(e.target.checked)} />
          {t('Read files inside the ZIP (up to 256 MiB)', '读取 ZIP 内的文件（最多 256 MiB）')}
        </label>
      )}
      {!target && !replyArchive && project.files.length > 0 && (
        <div className="mode-options">
          <button aria-pressed={mode === 'merge'} onClick={() => setMode('merge')}>
            <Plus />
            <span>
              <strong>{t('Add to this batch', '补充文件')}</strong>
              {t(
                'Keep existing files and skip identical copies.',
                '保留已有文件，自动跳过相同副本。',
              )}
            </span>
          </button>
          <button aria-pressed={mode === 'replace'} onClick={() => setMode('replace')}>
            <FolderOpen />
            <span>
              <strong>{t('Rescan from scratch', '重新扫描')}</strong>
              {t(
                'Replace the batch. Reapply decisions only to unchanged files.',
                '替换所有文件，仅对未变化的文件沿用手动选择。',
              )}
            </span>
          </button>
        </div>
      )}
    </Modal>
  )
}

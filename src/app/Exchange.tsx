import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Download, FileArchive, FileText, Inbox, ShieldCheck } from 'lucide-react'
import { makeSheet, renderForm, sheetFilename, slotLimit, type Need } from '../exchange/sheets.ts'
import {
  acceptReply,
  reviewReply,
  type ReviewedReply,
  type ReplyLine,
} from '../exchange/receive.ts'
import { unpackReply } from '../exchange/unpack.ts'
import { imageType } from '../io/inspect.ts'
import { Modal, Pager, SearchBox, useDesk } from './desk.tsx'
import { bytesLabel, download, filename, problem, ruleInfo, type Translate } from './helpers.ts'

export function useReply() {
  const { t, lang, perform, project, result, show } = useDesk()
  return (file: Blob) =>
    perform(t('Checking returned files', '正在核对回传包'), async (options) => {
      const items = await unpackReply(file, lang)
      const reply = await reviewReply(project, result, items, lang, options)
      options.signal?.throwIfAborted()
      show({ kind: 'reply', reply })
    })
}

export function ReplyButton() {
  const { t } = useDesk()
  const open = useReply()
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        type="file"
        ref={input}
        accept=".zip"
        hidden
        data-reply-input=""
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (file) open(file)
        }}
      />
      <button className="btn primary" onClick={() => input.current?.click()}>
        <Inbox />
        {t('Import reply ZIP', '导入回传 ZIP')}
      </button>
    </>
  )
}

const pageSize = 30
function toggle<T>(current: Set<T>, item: T) {
  const next = new Set(current)
  if (!next.delete(item)) next.add(item)
  return next
}

export function RequestDialog({ needs }: { needs: Need[] }) {
  const { t, lang, project, show, perform, note, markUnsaved } = useDesk()
  const unassigned = !needs[0].entry.owner
  const [selection, setSelection] = useState(
    () =>
      new Set(
        needs.slice(0, slotLimit).filter((n) => !unassigned || n.entry.id === needs[0].entry.id),
      ),
  )
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const owner = needs[0].entry.owner
  const activeRow = unassigned ? selection.values().next().value?.entry.id : undefined
  const filtered = useMemo(
    () =>
      needs.filter((n) =>
        [n.entry.id, n.entry.name, n.rule.name].some((s) =>
          s.toLowerCase().includes(query.toLowerCase()),
        ),
      ),
    [query, needs],
  )
  const ready = selection.size > 0 && selection.size <= slotLimit
  const close = () => show(null)
  const create = () =>
    perform(t('Preparing the form', '正在生成补件单'), async ({ signal }) => {
      const selected = needs.filter((n) => selection.has(n))
      const sheet = await makeSheet(project.batchId!, selected, lang, signal)
      signal?.throwIfAborted()
      const html = renderForm(__REQUEST_TEMPLATE__, sheet)
      download(sheetFilename(sheet), html, 'text/html;charset=utf-8')
      markUnsaved()
      close()
      note(
        t(
          'Form downloaded. Save this project before closing.',
          '补件单已下载。关闭前请保存当前项目。',
        ),
      )
    })
  return (
    <Modal
      size="wide"
      title={t('Create an offline form', '生成离线补件单')}
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('Cancel', '取消')}
          </button>
          <button className="btn primary" disabled={!ready} onClick={create}>
            <Download />
            {t('Download form', '下载补件单')}
          </button>
        </>
      }
    >
      <div className="exchange-note">
        <ShieldCheck />
        <div>
          <strong>{owner || activeRow || t('Choose one row', '请选择一行')}</strong>
          <p>
            {unassigned
              ? t(
                  'No owner column for these items. Select one ID per form. Selecting a different ID clears the prior selection.',
                  '以下材料未指定负责人，每次只能选一个编号。切换编号会清除上次选择。',
                )
              : t(
                  'Check the recipient. Only the selected IDs, names and requirements will be shared. Original files and filenames stay here.',
                  '请核对收件人。对方只会看到所选的编号、名称和要求，不包含原件或原始文件名。',
                )}
          </p>
        </div>
      </div>
      <div className="exchange-count">
        <strong aria-live="polite">
          {selection.size} / {needs.length} {t('selected', '项已选')}
        </strong>
        <button className="link" disabled={!selection.size} onClick={() => setSelection(new Set())}>
          {t('Clear', '清空')}
        </button>
        {!unassigned && filtered.length > 0 && (
          <button
            className="link"
            onClick={() => setSelection(new Set(filtered.slice(0, slotLimit)))}
          >
            {filtered.length > slotLimit
              ? t('Select first 1,000', '选前 1,000 项')
              : query
                ? t('Select matches', '选中搜索结果')
                : t('Select all', '全选')}
          </button>
        )}
      </div>
      {needs.length > 8 && (
        <SearchBox
          value={query}
          onChange={(s) => {
            setQuery(s)
            setPage(0)
          }}
          placeholder={t('Filter by row or requirement', '搜索编号、名称或材料')}
        />
      )}
      {needs.length > slotLimit && (
        <p className="dim">
          {t(
            'Up to 1,000 requirements per form. Filter or split larger requests.',
            '每张单据最多 1,000 项。请筛选后分批发送。',
          )}
        </p>
      )}
      <div className="exchange-list">
        {filtered.slice(page * pageSize, (page + 1) * pageSize).map((n) => (
          <label key={JSON.stringify([n.entry.id, n.rule.id])}>
            <input
              type="checkbox"
              checked={selection.has(n)}
              onChange={() =>
                setSelection(
                  unassigned && activeRow !== n.entry.id ? new Set([n]) : toggle(selection, n),
                )
              }
            />
            <span className="grow">
              <strong>{[n.entry.id, n.entry.name].filter(Boolean).join(' · ')}</strong>
              <span>
                {n.rule.name} <small>({n.rule.id})</small> ·{' '}
                {ruleInfo({ ...n.rule, min: n.count, max: n.count }, t)}
              </span>
            </span>
            <span className="exchange-tag">
              {n.replacing ? t('Replace', '需替换') : t('Missing', '缺件')}
            </span>
          </label>
        ))}
        {!filtered.length && <p className="dim">{t('No matches', '没有匹配项')}</p>}
      </div>
      <Pager n={filtered.length} page={page} setPage={setPage} size={pageSize} />
      <p className="exchange-tip">
        {t(
          'Send the HTML file to this owner. They can add files in a desktop browser and send you a ZIP. Keep a saved copy of this project to import it later.',
          '把 HTML 文件发给负责人。对方可在电脑浏览器里添加文件，再将 ZIP 发回。请保存当前项目，日后打开同一项目导入回传包。',
        )}
      </p>
    </Modal>
  )
}

function ReturnedThumbnail({ line }: { line: ReplyLine }) {
  const file = line.file
  const type = imageType(file)
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!type || !file.width || !file.height || file.width * file.height > 32_000_000) return
    const objectUrl = URL.createObjectURL(file.blob.slice(0, file.size, type))
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [file, type])
  return (
    <span className="reply-thumb">
      {url ? (
        <img src={url} loading="lazy" alt="" onError={() => setUrl('')} />
      ) : file.format === 'pdf' ? (
        <FileText />
      ) : (
        <FileArchive />
      )}
    </span>
  )
}

function reason(line: ReplyLine, t: Translate) {
  switch (line.blocked) {
    case 'full':
      return t('Already satisfied', '已满足要求')
    case 'conflict':
      return t('Resolve versions in Checklist first', '请先在核对表确认版本')
    case 'invalid':
      return line.failures.map((f) => problem(f, t)).join(' · ')
    case 'duplicate':
      return t('Same content in this requirement', '本项中已有相同内容')
    case 'previous':
      return t('Existing decision kept', '已保留原先的处理决定')
    default:
      return ''
  }
}

export function ReplyDialog({ reply }: { reply: ReviewedReply }) {
  const { project, t, show, change, fail } = useDesk()
  const [selection, setSelection] = useState(reply.suggested)
  const [page, setPage] = useState(0)
  const close = () => show(null)
  const commit = () => {
    try {
      const next = acceptReply(project, reply, selection)
      change(
        next,
        t(`Filed ${selection.size} returned items`, `已将 ${selection.size} 份回传文件归位`),
      )
      close()
    } catch (error) {
      fail(error)
    }
  }
  const counts = new Map<ReplyLine['destination'], number>()
  for (const index of selection) {
    const d = reply.lines[index].destination
    counts.set(d, (counts.get(d) ?? 0) + 1)
  }
  const replacements = Array.from(counts.entries()).flatMap(([d, count]) =>
    d.replacing.slice(0, count),
  )
  const blockedCount = reply.lines.filter((l) => l.blocked).length
  return (
    <Modal
      size="wide"
      title={t('Review returned files', '核对回传文件')}
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('Close', '关闭')}
          </button>
          <button className="btn primary" disabled={!selection.size} onClick={commit}>
            <Check />
            {t('Add selected', '确认归位')} ({selection.size})
          </button>
        </>
      }
    >
      <div className="exchange-note">
        <Inbox />
        <div>
          <strong>{reply.recipient}</strong>
          <p>
            {t(
              'This form identifies the batch. Confirm who sent the reply and review its contents.',
              '补件单只识别批次。请自行核对发送人和文件内容。',
            )}
          </p>
        </div>
      </div>
      <div className="exchange-count">
        <strong aria-live="polite">
          {selection.size} / {reply.lines.length} {t('selected', '份已选')}
        </strong>
        {blockedCount > 0 && (
          <small>
            {blockedCount} {t('skipped', '份已跳过')}
          </small>
        )}
        <button className="link" onClick={() => setSelection(new Set())} disabled={!selection.size}>
          {t('Clear', '清空')}
        </button>
        <button className="link" onClick={() => setSelection(reply.suggested)}>
          {t('Reset selection', '重置选择')}
        </button>
      </div>
      <div className="exchange-list">
        {reply.lines.slice(page * pageSize, (page + 1) * pageSize).map((line, i) => {
          const index = page * pageSize + i
          const { destination: d, file, blocked } = line
          const selected = selection.has(index)
          const full = !selected && (counts.get(d) ?? 0) >= d.room
          return (
            <label key={index} className={blocked ? 'skipped' : ''}>
              <input
                type="checkbox"
                checked={selected}
                disabled={!!blocked || full}
                onChange={() => setSelection(toggle(selection, index))}
              />
              <ReturnedThumbnail line={line} />
              <span className="grow">
                <strong>
                  {d.entry.id} · {d.cell.rule.name} {d.entry.name ? ' · ' + d.entry.name : ''}
                </strong>
                <span>
                  {filename(file.path)} · {bytesLabel(file.size)}
                </span>
                <small>
                  {reason(line, t) ||
                    (full
                      ? t(
                          'Clear another file to choose this version',
                          '取消勾选另一份后可选择此版本',
                        )
                      : t(`Choose up to ${d.room} for this item`, `本项最多选 ${d.room} 份`))}
                </small>
              </span>
            </label>
          )
        })}
      </div>
      <Pager n={reply.lines.length} page={page} setPage={setPage} size={pageSize} />
      {replacements.length > 0 && (
        <details className="reply-ignored">
          <summary>
            {t(
              replacements.length === 1
                ? 'The original will be kept under Ignored'
                : `${replacements.length} originals will be kept under Ignored`,
              `${replacements.length} 份不合格原件将保留在「已忽略」`,
            )}
          </summary>
          {replacements.map((id) => (
            <p key={id}>{id.slice(65)}</p>
          ))}
        </details>
      )}
      <p className="exchange-tip">
        {t(
          'Only checked files will be added. You can undo the import. Keep the reply ZIP with your originals or save a full backup.',
          '仅添加已勾选的文件，可撤销整次归位。请保留回传 ZIP，或保存完整备份。',
        )}
      </p>
    </Modal>
  )
}

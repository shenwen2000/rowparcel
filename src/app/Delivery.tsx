import { useMemo, useState } from 'react'
import {
  Archive,
  ArrowRight,
  Download,
  FileSpreadsheet,
  FolderCheck,
  FileInput,
  MessageSquareText,
  MoveRight,
  ShieldCheck,
} from 'lucide-react'
import { issuesCsv, manifestCsv, packDelivery, planDelivery } from '../io/delivery.ts'
import { followUpGroups } from '../io/reports.ts'
import { groupNeeds } from '../exchange/sheets.ts'
import { ReplyButton } from './Exchange.tsx'
import { practicePhoto } from './sample.ts'
import { loader } from '../io/files.ts'
import { excelReport } from '../io/workbook.ts'
import { compare } from '../project.ts'
import { bytesLabel, download, filename } from './helpers.ts'
import { CopyButton, Empty, Pager, SearchBox, useDesk } from './desk.tsx'

export function Requests() {
  const { project, result, lang, t, navigate, show, demo, fail } = useDesk()
  const [q, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const groups = useMemo(() => followUpGroups(result, lang), [result, lang])
  const needs = useMemo(() => groupNeeds(result), [result])
  const selected = groups.filter((g) => g.text.toLowerCase().includes(q.toLowerCase()))
  const current = Math.max(0, Math.min(page, Math.ceil(selected.length / 15) - 1))
  return (
    <div className="section">
      <div className="tool-row requests-toolbar">
        {!!groups.length && (
          <>
            <SearchBox
              value={q}
              onChange={(v) => {
                setQuery(v)
                setPage(0)
              }}
              placeholder={t('Search owners or requests', '搜索负责人或补件内容')}
            />
            <button
              className="btn"
              disabled={!selected.length}
              onClick={() =>
                download(
                  project.title + '-requests.txt',
                  selected.map((g) => g.text).join('\r\n\r\n'),
                  'text/plain;charset=utf-8',
                )
              }
            >
              <Download />
              {t('Save messages', '保存文案')}
            </button>
          </>
        )}
        <ReplyButton />
      </div>
      <div className="request-grid">
        {selected.slice(current * 15, current * 15 + 15).map(({ owner, rawOwner, text }) => {
          const request = needs.get(rawOwner)
          return (
            <article className="request-card" key={rawOwner}>
              <header>
                <span className="initial">{Array.from(owner)[0]?.toUpperCase()}</span>
                <h3>{owner}</h3>
                <CopyButton value={text} />
              </header>
              <pre>{text}</pre>
              <footer>
                {request?.length ? (
                  <>
                    <span>
                      {request.length}{' '}
                      {t(request.length === 1 ? 'item to collect' : 'items to collect', '项待补交')}
                    </span>
                    <button
                      className="btn small"
                      onClick={() => show({ kind: 'sheet', needs: request })}
                    >
                      <FileInput />
                      {t('Create form', '生成补件单')}
                    </button>
                  </>
                ) : (
                  <span>
                    {t(
                      'Resolve the versions in Checklist before requesting more files.',
                      '请先在核对表里确认版本，无需催交新文件。',
                    )}
                  </span>
                )}
              </footer>
              {demo &&
                rawOwner === 'Mika' &&
                request?.some((r) => r.entry.id === 'ST-105' && r.rule.id === 'cover') && (
                  <details className="try-reply">
                    <summary>
                      {t('Try a reply with a sample photo', '用样例照片试一次补交')}
                    </summary>
                    <p>
                      {t(
                        'Create and open the form above. Add this clock photo, download the reply ZIP, then import it here.',
                        '先生成并打开上方补件单，添加这张座钟照片。下载回传 ZIP，再回到这里导入。',
                      )}
                    </p>
                    <button
                      className="link"
                      onClick={() =>
                        practicePhoto()
                          .then((blob) => download('Pebble.jpg', blob))
                          .catch(fail)
                      }
                    >
                      <Download />
                      {t('Download practice photo', '下载练习照片')}
                    </button>
                  </details>
                )}
            </article>
          )
        })}
      </div>
      <Pager n={selected.length} page={current} setPage={setPage} size={15} />
      {!selected.length && (
        <Empty
          title={
            groups.length
              ? t('No matching requests', '未找到相关文案')
              : t('No outstanding requests', '无需催件')
          }
          hint={
            !groups.length
              ? t(
                  'Every row is complete. Check your delivery package.',
                  '所有行都已齐件，可以准备交付了。',
                )
              : ''
          }
        >
          {!groups.length && (
            <button className="btn primary" onClick={() => navigate('delivery')}>
              {t('Open delivery', '查看交付')}
              <ArrowRight />
            </button>
          )}
        </Empty>
      )}
    </div>
  )
}

export function Changes() {
  const { project, result, t } = useDesk()
  const changes = useMemo(
    () => (project.baseline ? compare(project.baseline, result) : null),
    [project.baseline, result],
  )
  if (!changes || (!project.files.length && project.baseline?.fileIds.length)) return null
  const { added, removed, resolved, regressed } = changes
  const lines = (items: string[]) =>
    items.slice(0, 150).join('\n') + (items.length > 150 ? '\n…' : '')
  return (
    <details className="changes">
      <summary>
        {t('Since the saved check', '与保存时相比')} ·{' '}
        {t(
          `${added.length} new, ${removed.length} absent, ${resolved.length} newly ready, ${regressed.length} no longer ready`,
          `新增 ${added.length} 份，未重现 ${removed.length} 份，补齐 ${resolved.length} 行，转为未齐 ${regressed.length} 行`,
        )}
      </summary>
      {[
        [t('New files', '新增文件'), lines(added.map((id) => id.slice(65)))],
        [t('Absent files', '未重现文件'), lines(removed.map((id) => id.slice(65)))],
        [t('Newly ready', '新齐件行'), lines(resolved)],
        [t('No longer ready', '转为未齐件'), lines(regressed)],
      ]
        .filter((row) => row[1])
        .map(([name, body]) => (
          <div key={name}>
            <strong>{name}</strong>
            <pre>{body}</pre>
          </div>
        ))}
      <p className="dim">
        {t(
          'A file with new content counts as a new version. Up to 150 entries are shown in each group.',
          '文件内容有变化会视作新版本。每组最多显示 150 条。',
        )}
      </p>
    </details>
  )
}

export function Delivery() {
  const { project, result, lang, t, perform, note, navigate } = useDesk()
  const [q, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const plan = useMemo(() => planDelivery(result), [result])
  const total = plan.reduce((sum, item) => sum + item.asset.size, 0)
  const filtered = plan.filter((item) =>
    [item.path, item.asset.path].some((s) => s.toLowerCase().includes(q.toLowerCase())),
  )
  const current = Math.max(0, Math.min(page, Math.ceil(filtered.length / 25) - 1))
  const remaining = result.rows.length - result.counts.ready
  const downloadZip = () =>
    perform(t('Packing complete rows', '正在打包齐件行'), async ({ signal, onProgress }) => {
      const read = loader(project.files)
      const zip = await packDelivery(
        result,
        (asset) => {
          signal?.throwIfAborted()
          return read(asset)
        },
        (done, total) => onProgress?.(done, total, ''),
      )
      signal?.throwIfAborted()
      download(project.title + '-ready.zip', zip, 'application/zip')
      note(t('Delivery ZIP prepared', '交付包已生成'))
    })
  const csv = (kind: 'issues' | 'manifest') =>
    download(
      project.title + '-' + kind + '.csv',
      kind === 'issues' ? issuesCsv(result, lang) : manifestCsv(result, lang),
      'text/csv;charset=utf-8',
    )
  const xlsx = () =>
    perform(t('Preparing Excel report', '正在生成 Excel 报告'), async ({ signal }) => {
      signal?.throwIfAborted()
      download(
        project.title + '-report.xlsx',
        excelReport(result, lang),
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      )
    })
  const excess = total >= 256 * 1024 * 1024
  return (
    <div className="section">
      <Changes />
      <div className="package-grid">
        <article className="package-main">
          <div className="package-graphic">
            <FolderCheck />
          </div>
          <div>
            <h2>
              {result.counts.ready} / {result.rows.length} {t('rows ready', '行可交付')}
            </h2>
            <p>
              {plan.length} {t('files', '份文件')} · {bytesLabel(total)} ·{' '}
              {t('Original content', '保留原始内容')}
            </p>
          </div>
          <button className="btn primary" onClick={downloadZip} disabled={!plan.length || excess}>
            <Archive />
            {t('Download ZIP', '下载 ZIP')}
          </button>
        </article>
        <p className="fineprint">
          <ShieldCheck />
          {excess
            ? t(
                'Over 256 MiB. Use the CLI with --copy for larger batches.',
                '超过 256 MiB。请用命令行 --copy 导出大批次。',
              )
            : t(
                'The ZIP contains complete rows only. Reports, unmatched files and ignored files stay out.',
                'ZIP 只含齐件行，报告、未匹配与已忽略文件都不会放入。',
              )}
        </p>
        <div className="report-buttons">
          <button className="excel" onClick={xlsx}>
            <span>
              <FileSpreadsheet />
              <strong>{t('Excel report', 'Excel 报告')}</strong>
            </span>
            <Download />
          </button>
          <button onClick={() => csv('issues')}>
            <span>
              <FileSpreadsheet />
              <strong>{t('Issues CSV', '问题清单 CSV')}</strong>
            </span>
            <Download />
          </button>
          <button onClick={() => csv('manifest')}>
            <span>
              <FileSpreadsheet />
              <strong>{t('File manifest CSV', '文件去向 CSV')}</strong>
            </span>
            <Download />
          </button>
          <button onClick={() => navigate('requests')}>
            <span>
              <MessageSquareText />
              <strong>{t('Follow-up messages', '补件文案')}</strong>
            </span>
            <ArrowRight />
          </button>
        </div>
        <p className="fineprint">
          {t(
            'The Excel report combines the checklist, issues, file manifest and messages. IDs stay as text.',
            'Excel 报告包含核对表、问题清单、文件去向和补件文案。编号按文本保存。',
          )}
        </p>
      </div>
      <div className="tool-row preview-title">
        <h2>{t('Delivery preview', '交付预览')}</h2>
        {plan.length > 0 && (
          <SearchBox
            value={q}
            onChange={(v) => {
              setPage(0)
              setQuery(v)
            }}
            placeholder={t('Find a filename', '搜索文件名')}
          />
        )}
      </div>
      {filtered.length ? (
        <div className="table-shell">
          <div className="path-line file-head">
            <span>{t('Source', '来源')}</span>
            <span />
            <span>{t('Inside the ZIP', '交付包内路径')}</span>
            <span>{t('Size', '大小')}</span>
          </div>
          {filtered.slice(current * 25, current * 25 + 25).map(({ asset, path }) => (
            <div className="path-line" key={asset.id}>
              <span title={asset.path}>
                {filename(asset.path)}
                <small>{asset.id.slice(0, 7)}</small>
              </span>
              <MoveRight />
              <code>{path}</code>
              <span>{bytesLabel(asset.size)}</span>
            </div>
          ))}
          <Pager n={filtered.length} page={current} setPage={setPage} size={25} />
        </div>
      ) : (
        <Empty
          title={
            q
              ? t('No matching files', '没有符合条件的文件')
              : t('No files ready to pack', '暂无可打包的文件')
          }
          hint={
            remaining
              ? t('Complete a row to include it in the ZIP.', '先补齐一行，它就会出现在交付包里。')
              : ''
          }
        >
          <button className="btn" onClick={() => navigate('review')}>
            {t('Back to checklist', '返回核对表')}
          </button>
        </Empty>
      )}
    </div>
  )
}

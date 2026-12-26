import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Download, EyeOff, Link2, Search, Undo2 } from 'lucide-react'
import type { Match, Target } from '../model.ts'
import { repeatedContent } from '../project.ts'
import { formatAsset, filename, download, problem, ruleInfo, type Translate } from './helpers.ts'
import { Empty, Modal, Pager, ResetFile, SearchBox, Thumbnail, useDesk } from './desk.tsx'

function label(source: Match['source'], t: Translate) {
  return {
    auto: t('Matched', '已匹配'),
    manual: t('Assigned', '手动指定'),
    unmatched: t('Unmatched', '未匹配'),
    ignored: t('Ignored', '已忽略'),
    ambiguous: t('Ambiguous', '归属不明'),
  }[source]
}

export function Files() {
  const { result, t, unmatched, show, inspectCell, rows, decide } = useDesk()
  const [kind, setKind] = useState<Match['source'] | 'all' | 'repeated'>(
    unmatched.length ? 'unmatched' : 'all',
  )
  const [search, setSearch] = useState('')
  const [current, setPage] = useState(0)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const groups = ['all', 'unmatched', 'ambiguous', 'repeated', 'auto', 'manual', 'ignored'] as const
  const duplicates = useMemo(() => repeatedContent(result).flat(), [result])
  const counts = useMemo(
    () =>
      groups.map((group) =>
        group === 'all'
          ? result.matches.length
          : group === 'repeated'
            ? duplicates.length
            : result.matches.filter((m) => m.source === group).length,
      ),
    [result, duplicates],
  )
  const list = useMemo(
    () =>
      (kind === 'repeated' ? duplicates : result.matches).filter(
        (m) =>
          (kind === 'all' || kind === 'repeated' || m.source === kind) &&
          m.asset.path.toLowerCase().includes(search.toLowerCase()),
      ),
    [result, kind, search, duplicates],
  )
  const page = Math.min(current, Math.max(0, Math.ceil(list.length / 40) - 1))
  const group = list.slice(page * 40, page * 40 + 40)
  const selection = group.filter((m) => checked.has(m.asset.id))
  const reset = () => {
    setPage(0)
    setChecked(new Set())
  }
  function bulk(ignore: boolean) {
    const ids = selection.map((m) => m.asset.id)
    if (ignore)
      decide(
        ids.map((assetId) => ({ assetId, target: null })),
        [],
        t('Selected files ignored', '已忽略所选文件'),
      )
    else decide([], ids, t('Automatic matching restored', '已恢复自动匹配'))
    setChecked(new Set())
  }
  return (
    <div className="section">
      <div className="pill-bar">
        {groups.map((key, i) => (
          <button
            key={key}
            aria-pressed={kind === key}
            className={kind === key ? 'on' : ''}
            onClick={() => {
              setKind(key)
              reset()
            }}
          >
            {key === 'all'
              ? t('All files', '全部文件')
              : key === 'repeated'
                ? t('Same content', '重复内容')
                : label(key, t)}
            <span>{counts[i]}</span>
          </button>
        ))}
      </div>
      {kind === 'repeated' && (
        <p className="dim duplicate-note">
          {t(
            'Files with the same content are grouped by their short ID. Shared manuals may be intentional. Nothing is removed automatically.',
            '内容相同的文件按短标识分组。共用说明书可能是正常的，工具不会自动移除。',
          )}
        </p>
      )}
      <div className="tool-row">
        <SearchBox
          value={search}
          onChange={(v) => {
            setSearch(v)
            reset()
          }}
          placeholder={t('Search file paths', '搜索文件路径')}
        />
        {selection.length > 0 && (
          <div className="toolbar-group">
            <span className="dim">
              {selection.length} {t('selected', '份已选')}
            </span>
            <button className="btn small" onClick={() => bulk(true)}>
              <EyeOff />
              {t('Ignore', '忽略')}
            </button>
            <button className="btn small" onClick={() => bulk(false)}>
              <Undo2 />
              {t('Reset', '重置')}
            </button>
          </div>
        )}
      </div>
      {group.length ? (
        <div className="table-shell">
          <div className="file-row file-head">
            <input
              type="checkbox"
              aria-label={t('Select this page', '选择本页')}
              checked={selection.length === group.length}
              onChange={(e) =>
                setChecked(new Set(e.target.checked ? group.map((m) => m.asset.id) : []))
              }
            />
            <span>{t('Original file', '原文件')}</span>
            <span>{t('Assignment', '归属')}</span>
            <span>{t('Actions', '操作')}</span>
          </div>
          {group.map((m) => {
            const { asset, targets, source } = m
            const target = targets.length === 1 ? targets[0] : undefined
            const row = target && rows.get(target.entryId)
            return (
              <div className="file-row" key={asset.id}>
                <input
                  type="checkbox"
                  aria-label={asset.path}
                  checked={checked.has(asset.id)}
                  onChange={(e) => {
                    const next = new Set(checked)
                    if (e.target.checked) next.add(asset.id)
                    else next.delete(asset.id)
                    setChecked(next)
                  }}
                />
                <button
                  className="item-label"
                  onClick={() => show({ kind: 'preview', assetId: asset.id })}
                >
                  <Thumbnail asset={asset} />
                  <span>
                    <strong title={asset.path}>{asset.path}</strong>
                    <small>
                      {formatAsset(asset)} · {asset.id.slice(0, 7)}
                    </small>
                  </span>
                </button>
                <div className="file-map">
                  {target && row ? (
                    <button className="link" onClick={() => inspectCell(target)}>
                      {target.entryId} ·{' '}
                      {row.cells.find((c) => c.rule.id === target.ruleId)?.rule.name}
                      <ArrowRight />
                    </button>
                  ) : null}
                  <small>
                    {label(source, t)}
                    {source === 'ambiguous' ? ' · ' + targets.length : ''}
                  </small>
                  {m.failures.length > 0 && (
                    <span className="error-text">
                      {m.failures.map((f) => problem(f, t)).join(' · ')}
                    </span>
                  )}
                </div>
                <div className="inline-links">
                  <button
                    className="btn small"
                    onClick={() => show({ kind: 'assign', assetId: asset.id })}
                  >
                    <Link2 />
                    {target ? t('Move', '改配') : t('Assign', '指定归属')}
                  </button>
                  {source === 'ignored' || source === 'manual' ? (
                    <ResetFile id={asset.id} />
                  ) : (
                    <button
                      className="link quiet"
                      onClick={() =>
                        decide(
                          [{ assetId: asset.id, target: null }],
                          [],
                          t('File ignored', '已忽略文件'),
                        )
                      }
                    >
                      {t('Ignore', '忽略')}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
          <Pager
            page={page}
            n={list.length}
            size={40}
            setPage={(p) => {
              setPage(p)
              setChecked(new Set())
            }}
          />
        </div>
      ) : (
        <Empty
          title={
            kind === 'unmatched' && !search
              ? t('All files accounted for', '每份文件都有去处了')
              : t('No files in this view', '当前没有文件')
          }
        >
          <button
            className="btn"
            onClick={() => {
              setSearch('')
              setKind('all')
              reset()
            }}
          >
            {t('Show all files', '查看全部文件')}
          </button>
        </Empty>
      )}
    </div>
  )
}

export function Assignment({ assetId, target }: { assetId?: string; target?: Target }) {
  const { matches, rows, t, show, project, decide, unmatched } = useDesk()
  const file = assetId ? matches.get(assetId) : null
  const [chosen, setChosen] = useState(assetId || '')
  const [entryId, setRow] = useState(
    target?.entryId ?? (file?.targets.length === 1 ? file.targets[0].entryId : ''),
  )
  const [ruleId, setRule] = useState(
    target?.ruleId ?? file?.targets[0]?.ruleId ?? project.recipe.rules[0].id,
  )
  const [search, setSearch] = useState('')
  const [limit, setLimit] = useState(50)
  const row = rows.get(entryId)
  const rule = project.recipe.rules.find((rule) => rule.id === ruleId)!
  const close = () => show(null)
  const query = search.trim().toLowerCase()
  const items = target ? unmatched.filter((m) => m.asset.path.toLowerCase().includes(query)) : []
  const entries = target
    ? []
    : project.entries.filter((e) =>
        [e.id, e.name, e.owner, ...e.aliases].some((v) => v.toLowerCase().includes(query)),
      )
  const commit = () => {
    if (!chosen || !row || !rule) return
    decide([{ assetId: chosen, target: { entryId, ruleId } }], [], t('File assigned', '文件已归位'))
    close()
  }
  const candidates = file?.source === 'ambiguous' && file.targets.length > 0 ? file.targets : []
  return (
    <Modal
      title={
        target ? t('Link an unmatched file', '选择未匹配文件') : t('Assign file', '指定文件归属')
      }
      onClose={close}
      footer={
        <>
          <button className="btn" onClick={close}>
            {t('Cancel', '取消')}
          </button>
          <button className="btn primary" onClick={commit} disabled={!chosen || !row}>
            <Check />
            {t('Confirm assignment', '确认归属')}
          </button>
        </>
      }
    >
      {file && (
        <div className="item-label static">
          <Thumbnail asset={file.asset} />
          <span>
            <strong>{file.asset.path}</strong>
            <small>{formatAsset(file.asset)}</small>
          </span>
        </div>
      )}
      {candidates.length > 0 && (
        <div className="candidate-box">
          <strong>{t('Possible matches', '可能匹配')}</strong>
          <div className="inline-links">
            {candidates.slice(0, 12).map((c) => (
              <button
                key={JSON.stringify(c)}
                className="btn small"
                onClick={() => {
                  setRow(c.entryId)
                  setRule(c.ruleId)
                  setSearch(c.entryId)
                }}
              >
                {c.entryId} · {project.recipe.rules.find((r) => r.id === c.ruleId)?.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {!target && (
        <label className="field">
          {t('Requirement', '材料类别')}
          <select value={ruleId} onChange={(e) => setRule(e.target.value)}>
            {project.recipe.rules.map((r) => (
              <option value={r.id} key={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="pick-target">
        <div>
          <strong>
            {row
              ? row.entry.id + ' · ' + row.entry.name
              : t('Choose a row below', '在下方选择归属行')}
          </strong>{' '}
          → {rule.name}
        </div>
        <p>{ruleInfo(rule, t)}</p>
      </div>
      <SearchBox
        placeholder={
          target ? t('Find a file by name', '搜索文件名') : t('Search name or ID', '搜索名称或编号')
        }
        value={search}
        onChange={(v) => {
          setSearch(v)
          setLimit(50)
        }}
      />
      <div className="pick-list">
        {items.slice(0, limit).map((m) => (
          <button
            key={m.asset.id}
            aria-pressed={chosen === m.asset.id}
            className="item-label"
            onClick={() => setChosen(m.asset.id)}
          >
            <Thumbnail asset={m.asset} />
            <span>
              <strong>{m.asset.path}</strong>
              <small>{formatAsset(m.asset)}</small>
            </span>
            {chosen === m.asset.id && <Check />}
          </button>
        ))}
        {entries.slice(0, limit).map((e) => (
          <button
            key={e.id}
            aria-pressed={entryId === e.id}
            className="item-label"
            onClick={() => setRow(e.id)}
          >
            <span>
              <strong>
                {e.id} · {e.name}
              </strong>
              <small>{e.owner}</small>
            </span>
            {entryId === e.id && <Check />}
          </button>
        ))}
        {!items.length && !entries.length && (
          <p className="dim">
            <Search /> {t('No matches', '没有结果')}
          </p>
        )}
        {items.length + entries.length > limit && (
          <button className="btn small" onClick={() => setLimit((l) => l + 50)}>
            {t('Show more', '显示更多')}
          </button>
        )}
      </div>
      <p className="dim">
        {t(
          'Manual assignments still need to pass every file check.',
          '手动指定后仍会检查文件格式、大小与尺寸。',
        )}
      </p>
    </Modal>
  )
}

export function Preview({ id }: { id: string }) {
  const { files, t, show } = useDesk()
  const file = files.get(id)!
  const [snippet, setSnippet] = useState('')
  useEffect(() => {
    let active = true
    if (/\.(txt|md|json|csv|tsv|log)$/i.test(file.path))
      file.blob
        .slice(0, 16000)
        .text()
        .then((s) => {
          if (active) setSnippet(s)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [file])
  return (
    <Modal
      title={filename(file.path)}
      size="wide"
      onClose={() => show(null)}
      footer={
        <>
          <button className="btn" onClick={() => download(filename(file.path), file.blob)}>
            <Download />
            {t('Save original', '下载原件')}
          </button>
          <button className="btn primary" onClick={() => show({ kind: 'assign', assetId: id })}>
            <Link2 />
            {t('Assign file', '指定归属')}
          </button>
        </>
      }
    >
      <div className="preview-full">
        {snippet ? (
          <pre>
            {snippet}
            {file.size > 16000 ? '…' : ''}
          </pre>
        ) : (
          <Thumbnail asset={file} large />
        )}
      </div>
      <p className="wrap">{file.path}</p>
      <p className="dim">
        {formatAsset(file)} · {t('File ID', '文件标识')} {file.id.slice(0, 16)}
      </p>
    </Modal>
  )
}

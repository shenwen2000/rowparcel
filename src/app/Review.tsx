import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  FilePlus2,
  Files,
  FolderOpen,
  Image as Picture,
  Link2,
  Maximize2,
  Minus,
  MoveRight,
  Plus,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { Cell, Match, Row, Status, Target } from '../model.ts'
import { imageType } from '../io/inspect.ts'
import {
  Badge,
  Empty,
  Modal,
  Pager,
  ResetFile,
  SearchBox,
  statusIcons,
  Thumbnail,
  useDesk,
} from './desk.tsx'
import { filename, formatAsset, problem, ruleInfo, statuses, statusText } from './helpers.ts'

const pageSize = 40
type Filter = 'all' | 'problems' | Status
const firstIssue = (row: Row) => row.cells.find((c) => c.status !== 'ready') ?? row.cells[0]
const targetOf = (row: Row, cell: Cell) => ({ entryId: row.entry.id, ruleId: cell.rule.id })

function Counters({ filter, setFilter }: { filter: Filter; setFilter: (s: Filter) => void }) {
  const { result, t } = useDesk()
  const total = result.rows.length
  return (
    <div className="stats" role="group" aria-label={t('Filter by row status', '按行状态筛选')}>
      {statuses.map((status) => {
        const n = result.counts[status],
          Icon = statusIcons[status]
        return (
          <button
            key={status}
            className={'stat ' + status}
            aria-pressed={filter === status}
            onClick={() => setFilter(filter === status ? 'all' : status)}
          >
            <span className="stat-title">
              <Icon />
              {statusText(status, t)}
            </span>
            <span className="stat-number">
              {n.toLocaleString()}
              <small>{Math.round((n / total) * 100)}%</small>
            </span>
            <span className="stat-meter">
              <span style={{ width: (n / total) * 100 + '%' }} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

function Indicator({ cell }: { cell: Cell }) {
  const { status, files, candidates, rule } = cell
  const { t } = useDesk()
  const found = files.length + candidates.length
  if (status === 'ready' && !found)
    return (
      <span className="cell-icon muted">
        <Minus />
      </span>
    )
  return (
    <span className={'cell-icon ' + status}>
      {status === 'ready' ? (
        <CircleCheck />
      ) : status === 'invalid' ? (
        <CircleAlert />
      ) : status === 'review' ? (
        <Files />
      ) : (
        <CircleDashed />
      )}
      {status === 'review'
        ? found
        : status === 'ready' && rule.max > 1
          ? found
          : status === 'missing' && found
            ? found + '/' + rule.min
            : null}
      <span className="sr-only">{statusText(status, t)}</span>
    </span>
  )
}

export function Review() {
  const { result, project, t, selected, inspectCell, unmatched, navigate, show, rows } = useDesk()
  const [search, setSearch] = useState('')
  const [filter, setStatus] = useState<Filter>('all')
  const [owner, setOwner] = useState('')
  const [order, setOrder] = useState(0)
  const [current, setCurrent] = useState(0)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 1120px)').matches)
  useEffect(() => {
    const mq = matchMedia('(max-width: 1120px)')
    const change = () => setMobile(mq.matches)
    mq.addEventListener('change', change)
    return () => mq.removeEventListener('change', change)
  }, [])
  const owners = useMemo(
    () => Array.from(new Set(project.entries.map((e) => e.owner).filter(Boolean))).sort(),
    [project.entries],
  )
  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = result.rows.filter((r) => {
      const e = r.entry
      if (owner && e.owner !== owner) return false
      if (filter === 'problems' ? r.status === 'ready' : filter !== 'all' && filter !== r.status)
        return false
      return !q || [e.id, e.name, e.owner, ...e.aliases].some((v) => v.toLowerCase().includes(q))
    })
    if (order)
      filtered.sort(
        (a, b) => order * a.entry.id.localeCompare(b.entry.id, undefined, { numeric: true }),
      )
    return filtered
  }, [result, search, owner, filter, order])
  const page = Math.max(0, Math.min(current, Math.ceil(list.length / pageSize) - 1))
  const resetPage = () => {
    setCurrent(0)
    inspectCell(null)
  }
  const selectFilter = (s: Filter) => {
    setStatus(s)
    resetPage()
  }
  const focus = selected ? rows.get(selected.entryId) : null
  const focusedCell = focus?.cells.find((c) => c.rule.id === selected?.ruleId)
  const close = () => inspectCell(null)
  const ruleCount = project.recipe.rules.length
  const focusNext = () => {
    if (!selected) return
    const issues: Target[] = []
    let index = 0
    for (const row of list)
      for (const cell of row.cells) {
        if (cell.status !== 'ready') issues.push(targetOf(row, cell))
        if (row.entry.id === selected.entryId && cell.rule.id === selected.ruleId)
          index = issues.length
      }
    const target = issues[index] ?? issues[0]
    if (!target || (target.entryId === selected.entryId && target.ruleId === selected.ruleId)) {
      close()
      return
    }
    setCurrent(Math.floor(list.findIndex((r) => r.entry.id === target.entryId) / pageSize))
    inspectCell(target)
    window.requestAnimationFrame(() =>
      document
        .querySelector('.selected-cell')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
    )
  }
  const panel = focus && focusedCell && (
    <Inspector
      key={JSON.stringify(selected)}
      row={focus}
      cell={focusedCell}
      onNext={focusNext}
      mobile={mobile}
    />
  )
  return (
    <>
      <Counters filter={filter} setFilter={selectFilter} />
      {!project.files.length && (
        <button className="callout" onClick={() => show({ kind: 'add' })}>
          <FolderOpen />
          <span>
            <strong>{t('Add your source files', '添加待核对的文件')}</strong>
            {t(
              'Select a folder or ZIP to check it against the list.',
              '选择文件夹或 ZIP，即可按清单核对。',
            )}
          </span>
          <Plus />
        </button>
      )}
      <div className={'board ' + (panel && !mobile ? 'with-detail' : '')}>
        <div className="review-main">
          <div className="tool-row">
            <SearchBox
              value={search}
              onChange={(v) => {
                setSearch(v)
                resetPage()
              }}
              placeholder={t('Search name, ID or owner', '搜索名称、编号或负责人')}
            />
            <div className="toolbar-group">
              {!!owners.length && (
                <label className="filter-select owner-filter">
                  <select
                    aria-label={t('Filter by owner', '按负责人筛选')}
                    value={owner}
                    onChange={(e) => {
                      setOwner(e.target.value)
                      resetPage()
                    }}
                  >
                    <option value="">{t('All owners', '全部负责人')}</option>
                    {owners.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                  <ChevronDown />
                </label>
              )}
              <label className="filter-select">
                <SlidersHorizontal />
                <select
                  aria-label={t('Filter rows', '行筛选')}
                  value={filter}
                  onChange={(e) => selectFilter(e.target.value as Filter)}
                >
                  <option value="all">{t('All rows', '全部行')}</option>
                  <option value="problems">{t('Needs work', '未齐件')}</option>
                  {statuses.map((s) => (
                    <option value={s} key={s}>
                      {statusText(s, t)}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
            </div>
          </div>
          <div className="table-shell">
            <div className="table-scroll">
              <table
                className="matrix"
                style={
                  {
                    minWidth: Math.max(540, 300 + ruleCount * 92),
                    '--column-count': ruleCount,
                  } as React.CSSProperties
                }
              >
                <thead>
                  <tr>
                    <th scope="col">
                      <button
                        onClick={() => {
                          setOrder(order === 0 ? 1 : order === 1 ? -1 : 0)
                          resetPage()
                        }}
                        className="header-sort"
                      >
                        {t('Item', '项目')}{' '}
                        {order === 0 ? <ChevronsUpDown /> : order === 1 ? '↑' : '↓'}
                      </button>
                    </th>
                    {project.recipe.rules.map((rule) => (
                      <th title={ruleInfo(rule, t)} scope="col" key={rule.id}>
                        {rule.name}
                      </th>
                    ))}
                    <th scope="col">{t('Status', '状态')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(page * pageSize, (page + 1) * pageSize).map((row) => {
                    const { entry } = row
                    const active = selected?.entryId === entry.id
                    const pick = () => inspectCell(targetOf(row, firstIssue(row)))
                    const thumbnail =
                      row.cells.flatMap((c) => c.files).find((m) => imageType(m.asset))?.asset ??
                      row.cells.find((c) => c.files.length)?.files[0].asset
                    return (
                      <tr key={entry.id} className={active ? 'selected-row' : ''}>
                        <th scope="row">
                          <button
                            className="item-label"
                            onClick={pick}
                            title={[entry.id, entry.name, entry.owner].filter(Boolean).join(' · ')}
                          >
                            <Thumbnail asset={thumbnail} />
                            <span>
                              <strong>{entry.name || entry.id}</strong>
                              <small>
                                {[entry.name ? entry.id : '', entry.owner]
                                  .filter(Boolean)
                                  .join(' · ') || t('No owner', '无负责人')}
                              </small>
                            </span>
                          </button>
                        </th>
                        {row.cells.map((cell) => {
                          const current = active && cell.rule.id === selected.ruleId
                          return (
                            <td key={cell.rule.id}>
                              <button
                                className={'cell-btn' + (current ? ' selected-cell' : '')}
                                aria-pressed={current}
                                aria-label={[
                                  entry.id,
                                  cell.rule.name,
                                  statusText(cell.status, t),
                                ].join(' · ')}
                                title={cell.rule.name + ' · ' + ruleInfo(cell.rule, t)}
                                onClick={() => inspectCell(current ? null : targetOf(row, cell))}
                              >
                                <Indicator cell={cell} />
                              </button>
                            </td>
                          )
                        })}
                        <td>
                          <button
                            className="row-status"
                            onClick={pick}
                            aria-label={entry.id + ' · ' + statusText(row.status, t)}
                          >
                            <Badge status={row.status} />
                            <ChevronRight />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {!list.length && (
              <Empty title={t('No matching rows', '没有符合条件的行')}>
                <button
                  className="btn"
                  onClick={() => {
                    setOwner('')
                    setSearch('')
                    selectFilter('all')
                  }}
                >
                  {t('Clear filters', '清空筛选')}
                </button>
              </Empty>
            )}
            <div className="table-foot">
              <span>
                {t(
                  `${list.length} of ${result.rows.length} rows`,
                  `共 ${result.rows.length} 行，显示 ${list.length} 行`,
                )}
              </span>
              <Pager
                n={list.length}
                size={pageSize}
                page={page}
                setPage={(n) => {
                  setCurrent(n)
                  close()
                }}
              />
              {!!unmatched.length && (
                <button className="link" onClick={() => navigate('files')}>
                  {unmatched.length} {t('unmatched', '份未匹配')} <MoveRight />
                </button>
              )}
            </div>
          </div>
        </div>
        {panel &&
          (mobile ? (
            <Modal onClose={close} title={t('File review', '文件核对')} size="inspect-modal">
              {panel}
            </Modal>
          ) : (
            panel
          ))}
      </div>
    </>
  )
}

function Inspector({
  row,
  cell,
  onNext,
  mobile,
}: {
  row: Row
  cell: Cell
  onNext: () => void
  mobile: boolean
}) {
  const { entry } = row
  const { rule, status, files, candidates } = cell
  const { t, show, inspectCell, unmatched, decide } = useDesk()
  const [limit, setLimit] = useState(12)
  const target = targetOf(row, cell)
  const conflict = files.length > rule.max
  const choices = conflict && rule.max === 1 && !candidates.length
  const matches = [...files, ...candidates]
  const heading = {
    missing: t('Add the missing file', '补充缺少的文件'),
    invalid: t('Check the file requirements', '请检查文件规格'),
    ready: t('Requirement met', '符合要求'),
    review: candidates.length
      ? t('Confirm where these belong', '确认文件归属')
      : choices
        ? t('Choose a version', '选择要保留的版本')
        : t('Too many files', '文件数量过多'),
  }[status]
  const resolve = (match: Match) => {
    decide(
      files.map((file) => ({ assetId: file.asset.id, target: file === match ? target : null })),
      [],
      t('Version selected. Other versions set aside.', '已选定版本，其他版本已忽略。'),
    )
  }
  return (
    <aside className="inspector">
      {!mobile && (
        <div className="inspect-title">
          <h2>{t('File review', '文件核对')}</h2>
          <button
            className="icon tiny"
            aria-label={t('Close details', '关闭详情')}
            onClick={() => inspectCell(null)}
          >
            <X />
          </button>
        </div>
      )}
      <div className="inspect-body">
        <div className="inspect-item">
          <span>
            <strong>{entry.name || entry.id}</strong>
            <small>{[entry.id, entry.owner].filter(Boolean).join(' · ')}</small>
          </span>
          <Badge status={row.status} />
        </div>
        <div className="rule-tabs">
          {row.cells.map((c) => (
            <button
              key={c.rule.id}
              className={c === cell ? 'on' : ''}
              aria-pressed={c === cell}
              onClick={() => inspectCell(targetOf(row, c))}
            >
              <i className={c.status} />
              {c.rule.name}
            </button>
          ))}
        </div>
        <h3 className="task-title">{heading}</h3>
        <p className="dim specs">{ruleInfo(rule, t)}</p>
        {(choices || candidates.length > 0) && (
          <p className="tip">
            {candidates.length
              ? t(
                  'More than one match. Assign each file to one row and requirement.',
                  '存在多种匹配，请为文件指定唯一的行和类别。',
                )
              : t('Keep one file. The others will be set aside.', '选定一份后，其余版本会被忽略。')}
          </p>
        )}
        <div className={'versions' + (choices && files.length === 2 ? ' pair' : '')}>
          {matches.slice(0, limit).map((m, i) => {
            const { asset } = m
            return (
              <div className="file-card" key={asset.id}>
                <button
                  className="preview-trigger"
                  title={t('File details', '文件详情') + ' · ' + asset.path}
                  onClick={() => show({ kind: 'preview', assetId: asset.id })}
                >
                  <Thumbnail asset={asset} large />
                  <Maximize2 />
                </button>
                <div className="file-body">
                  <strong title={asset.path}>{filename(asset.path)}</strong>
                  <small>{formatAsset(asset)}</small>
                  {m.source === 'ambiguous' && (
                    <p>
                      {t('Possible match', '可能匹配')} · {m.targets.length}
                    </p>
                  )}
                  {m.failures.map((f) => (
                    <p className="error-text" key={f}>
                      {problem(f, t)}
                    </p>
                  ))}
                  {choices && (
                    <button
                      className="btn small full"
                      disabled={!!m.failures.length}
                      onClick={() => resolve(m)}
                    >
                      <Check />
                      {t('Keep ' + (i + 1), '保留版本 ' + (i + 1))}
                    </button>
                  )}
                  {m.source === 'ambiguous' && (
                    <button
                      className="btn small full"
                      onClick={() => decide([{ target, assetId: asset.id }])}
                    >
                      <Check />
                      {t('Assign here', '归到这里')}
                    </button>
                  )}
                  <div className="inline-links">
                    <button
                      className="link"
                      onClick={() => show({ kind: 'assign', assetId: asset.id })}
                    >
                      {t('Move', '改配')}
                    </button>
                    {m.source === 'manual' && <ResetFile id={asset.id} />}
                    <button
                      className="link quiet"
                      onClick={() =>
                        decide(
                          [{ assetId: asset.id, target: null }],
                          [],
                          t('File set aside', '已忽略文件'),
                        )
                      }
                    >
                      {t('Ignore', '忽略')}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
        {matches.length > limit && (
          <button className="btn small" onClick={() => setLimit((l) => l + 12)}>
            {t('Show more', '显示更多')}
          </button>
        )}
        {!matches.length && (
          <div className="absent">
            <Picture />
            <span>{t('No files here yet', '暂无文件')}</span>
          </div>
        )}
        <div className="add-line">
          {(status !== 'ready' || files.length < rule.max) && !!unmatched.length && (
            <button className="btn small" onClick={() => show({ kind: 'assign', target })}>
              <Link2 />
              {t('Link existing', '从未匹配中选')}
            </button>
          )}
          <button className="btn small" onClick={() => show({ kind: 'add', target })}>
            <FilePlus2 />
            {t('Add here', '添加至此')}
          </button>
        </div>
      </div>
      <div className="inspector-foot">
        <button className="link" onClick={onNext}>
          {t('Next issue', '下一个问题')}
          <ArrowRight />
        </button>
      </div>
    </aside>
  )
}

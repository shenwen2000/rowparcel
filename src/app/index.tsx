import { createRoot } from 'react-dom/client'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Archive,
  ArrowUpFromLine,
  BookOpen,
  Check,
  ChevronRight,
  CloudOff,
  FileSpreadsheet,
  Folder,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  Inbox,
  Languages,
  ListChecks,
  LoaderCircle,
  Menu,
  MessageSquareText,
  Pencil,
  Plus,
  Redo2,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react'
import { evaluate, updateDecisions, type Project } from '../project.ts'
import type { Audit, Language, Target } from '../model.ts'
import { DeskContext, Modal, type Desk, type View, type Popup } from './desk.tsx'
import { Review } from './Review.tsx'
import { Files } from './Files.tsx'
import { Rules } from './Rules.tsx'
import { Changes, Delivery, Requests } from './Delivery.tsx'
import { Dialogs } from './Dialogs.tsx'
import { sampleProject, translateSample } from './sample.ts'
import { droppedFiles, errorText, translate } from './helpers.ts'
import mark from './mark.svg'
import './styles.css'
import './matrix.css'
import './forms.css'
import './sections.css'
import './mobile.css'
import './exchange.css'

interface Current {
  project: Project
  result: Audit
  demo: boolean
}
interface Progress {
  title: string
  controller: AbortController
  done?: number
  total?: number
  path?: string
}
const langAtStart: Language =
  location.hash === '#zh'
    ? 'zh'
    : location.hash === '#en'
      ? 'en'
      : navigator.language.startsWith('zh')
        ? 'zh'
        : 'en'

function App({ initial }: { initial: Project }) {
  const [lang, setLang] = useState<Language>(langAtStart)
  const t = translate(lang)
  const [session, setSession] = useState<Current>(() => ({
    project: initial,
    result: evaluate(initial),
    demo: true,
  }))
  const { project, result, demo } = session
  const [dirty, setDirty] = useState(false)
  const [view, setView] = useState<View>('review')
  const [popup, show] = useState<Popup | null>(null)
  const [selected, setSelected] = useState<Target | null>(() =>
    matchMedia('(min-width:1121px)').matches && initial.entries[0]
      ? { entryId: initial.entries[0].id, ruleId: initial.recipe.rules[0].id }
      : null,
  )
  const [token, setToken] = useState(0)
  const [past, setPast] = useState<Project[]>([])
  const [future, setFuture] = useState<Project[]>([])
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<Progress | null>(null)
  const [menu, setMenu] = useState(false)
  const [dropping, setDropping] = useState(false)
  const lastNotice = useRef<number | undefined>(undefined)
  const main = useRef<HTMLElement>(null)
  const lock = useRef(false)
  const indexes = useMemo(
    () => ({
      files: new Map(project.files.map((f) => [f.id, f])),
      matches: new Map(result.matches.map((m) => [m.asset.id, m])),
      rows: new Map(result.rows.map((r) => [r.entry.id, r])),
      unmatched: result.matches.filter((m) => m.source === 'unmatched'),
    }),
    [result, project.files],
  )
  const fail = (e: unknown) => setError(errorText(e, lang))
  function note(message: string) {
    setNotice(message)
    window.clearTimeout(lastNotice.current)
    lastNotice.current = window.setTimeout(() => setNotice(''), 3200)
  }
  function navigate(next: View) {
    setMenu(false)
    setView(next)
    setSelected(null)
    setNotice('')
    main.current?.scrollTo({ top: 0 })
  }
  function inspectCell(target: Target | null) {
    if (target && view !== 'review') navigate('review')
    setSelected(target)
  }
  function start(next: Project, asDemo = false, saved = false) {
    const ready = { project: next, result: evaluate(next), demo: asDemo }
    const commit = () => {
      setSession(ready)
      setDirty(false)
      setPast([])
      setFuture([])
      setToken((v) => v + 1)
      setNotice('')
      show(null)
      navigate('review')
      if (!asDemo && !saved) setDirty(true)
      if (!next.files.length) show({ kind: 'add' })
      else if (asDemo && matchMedia('(min-width:1121px)').matches)
        setSelected({ entryId: next.entries[0].id, ruleId: next.recipe.rules[0].id })
    }
    if (dirty)
      show({
        kind: 'confirm',
        title: t('Leave this project?', '离开当前项目？'),
        body: t(
          'You have unsaved changes. Cancel and save this project if you need to return to it.',
          '还有未保存的修改。如需稍后继续，请取消并保存当前项目。',
        ),
        label: t('Leave and continue', '离开并继续'),
        action: commit,
      })
    else commit()
  }
  function change(next: Project, label: string, reset = false) {
    const updated = evaluate(next)
    setPast((prev) => [...prev.slice(-19), project])
    setFuture([])
    setSession({ project: next, result: updated, demo })
    if (reset) {
      setToken((n) => n + 1)
      navigate('review')
    }
    setDirty(true)
    note(label)
  }
  const undo = past.length
    ? () => {
        const previous = past[past.length - 1]
        setSession({ project: previous, result: evaluate(previous), demo })
        setPast(past.slice(0, -1))
        setFuture([...future, project])
        setDirty(true)
        note(t('Change undone', '已撤销'))
      }
    : null
  const redo = future.length
    ? () => {
        const next = future[future.length - 1]
        setSession({ project: next, result: evaluate(next), demo })
        setFuture(future.slice(0, -1))
        setPast([...past, project])
        setDirty(true)
        note(t('Change restored', '已重做'))
      }
    : null
  const decide: Desk['decide'] = (
    items,
    reset = [],
    label = t('Assignment updated', '已更新文件归属'),
  ) => {
    try {
      change({ ...project, decisions: updateDecisions(project.decisions, items, reset) }, label)
    } catch (e) {
      fail(e)
    }
  }
  const perform: Desk['perform'] = async (title, job) => {
    if (lock.current) return
    lock.current = true
    const controller = new AbortController()
    setBusy({ title, controller })
    let last = 0
    try {
      await new Promise((resolve) => setTimeout(resolve, 16))
      await job({
        signal: controller.signal,
        onProgress: (done, total, path) => {
          const now = performance.now()
          if (done !== total && now - last < 70) return
          last = now
          setBusy({ title, controller, done, total, path })
        },
      })
    } catch (e) {
      if (!controller.signal.aborted) fail(e)
    } finally {
      setBusy(null)
      lock.current = false
    }
  }
  const switchLanguage = () => {
    const next = lang === 'zh' ? 'en' : 'zh'
    setLang(next)
    setNotice('')
    if (demo && !dirty && !past.length) {
      const updated = translateSample(project, next)
      setSession({ project: updated, result: evaluate(updated), demo: true })
    }
  }
  useEffect(() => {
    document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : 'en'
    document.title = project.title + ' · RowParcel'
  }, [lang, project.title])
  useEffect(() => {
    const keyboard = (e: KeyboardEvent) => {
      if (popup || busy || error || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        setMenu(false)
        setSelected(null)
        return
      }
      const el = e.target as HTMLElement
      if (el.closest('input,textarea,select,[contenteditable]')) return
      if (!e.ctrlKey && !e.metaKey) {
        if (e.key === '/') {
          const search = document.querySelector<HTMLInputElement>('.tool-row input[type=search]')
          if (search) {
            e.preventDefault()
            search.focus()
          }
        }
        return
      }
      const key = e.key.toLowerCase()
      if (key === 's' || key === 'o') {
        e.preventDefault()
        show({ kind: key === 's' ? 'save' : 'load' })
      }
      if (key === 'z' || key === 'y') {
        e.preventDefault()
        ;(e.shiftKey || key === 'y' ? redo : undo)?.()
      }
    }
    const before = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    window.addEventListener('keydown', keyboard)
    window.addEventListener('beforeunload', before)
    return () => {
      window.removeEventListener('keydown', keyboard)
      window.removeEventListener('beforeunload', before)
    }
  })
  useEffect(() => {
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      if (!popup && !busy && !error && !document.querySelector('dialog[open]')) setDropping(true)
    }
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setDropping(false)
    }
    const drop = async (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setDropping(false)
      if (popup || busy || error || document.querySelector('dialog[open]')) return
      try {
        const sources = await droppedFiles(e.dataTransfer)
        if (sources.length) show({ kind: 'add', sources })
      } catch (e) {
        fail(e)
      }
    }
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [popup, busy, error])
  const nav = [
    ['review', ListChecks, t('Checklist', '核对表')],
    ['files', Inbox, t('Files', '文件库')],
    ['requests', MessageSquareText, t('Follow-ups', '补件文案')],
    ['rules', SlidersHorizontal, t('Rules', '验收规则')],
    ['delivery', Archive, t('Delivery', '交付预览')],
  ] as const
  const viewName = nav.find(([id]) => id === view)![2]
  const description = {
    review: t(
      `${result.rows.length} rows · ${project.files.length} files · ${project.recipe.rules.length} requirements`,
      `${result.rows.length} 行清单 · ${project.files.length} 份文件 · ${project.recipe.rules.length} 类材料`,
    ),
    files: t(
      'Review unassigned files, correct matches or restore ignored versions.',
      '查找未匹配文件，调整归属或恢复已忽略的版本。',
    ),
    requests: t(
      'Copy a message or send an offline form. Import the reply ZIP here to review its files.',
      '按负责人复制文案或生成离线补件单。收到回传 ZIP 后，在这里核对并归位。',
    ),
    rules: t(
      'Specify the files, formats and dimensions each row needs.',
      '设定每行需要的文件、数量、格式和尺寸。',
    ),
    delivery: t(
      'Review the output names and download complete rows.',
      '检查文件去向与命名，下载已齐件的内容。',
    ),
  }
  const menuPopup = (p: Popup) => {
    setMenu(false)
    show(p)
  }
  const desk: Desk = {
    lang,
    t,
    project,
    result,
    demo,
    dirty,
    ...indexes,
    view,
    navigate,
    show,
    note,
    perform,
    fail,
    start,
    change,
    saved: () => setDirty(false),
    markUnsaved: () => setDirty(true),
    decide,
    undo,
    redo,
    selected,
    inspectCell,
  }
  return (
    <DeskContext.Provider value={desk}>
      <div className={'app' + (menu ? ' show-menu' : '')}>
        {menu && (
          <button
            className="scrim"
            onClick={() => setMenu(false)}
            aria-label={t('Close menu', '关闭菜单')}
          />
        )}
        <aside className="side">
          <div className="brand">
            <img src={mark} alt="" />
            <span>RowParcel</span>
            <button
              className="icon mobile"
              onClick={() => setMenu(false)}
              aria-label={t('Close menu', '关闭菜单')}
            >
              <X />
            </button>
          </div>
          <button className="btn new" onClick={() => menuPopup({ kind: 'new' })}>
            <Plus />
            {t('New project', '新建项目')}
          </button>
          <nav aria-label={t('Workspace', '工作区')}>
            <div className="section-label">{t('Workspace', '工作区')}</div>
            {nav.map(([id, Icon, label]) => (
              <button
                key={id}
                className={'nav-item' + (id === view ? ' active' : '')}
                onClick={() => navigate(id)}
                aria-current={id === view ? 'page' : undefined}
              >
                <Icon />
                {label}
                {id === 'files' && indexes.unmatched.length > 0 && (
                  <span className="count">{indexes.unmatched.length}</span>
                )}
              </button>
            ))}
            <div className="section-label">{t('Project', '项目')}</div>
            <button className="nav-item" onClick={() => menuPopup({ kind: 'load' })}>
              <FolderOpen />
              {t('Open project', '打开项目')}
            </button>
            <button className="nav-item" onClick={() => menuPopup({ kind: 'save' })}>
              <Save />
              {t('Save project', '保存项目')}
              {dirty && <i className="changed" />}
            </button>
            <button className="nav-item" onClick={() => menuPopup({ kind: demo ? 'new' : 'list' })}>
              <FileSpreadsheet />
              {demo ? t('Import my list', '导入我的清单') : t('Replace list', '替换清单')}
            </button>
          </nav>
          <div className="side-bottom">
            <button className="nav-item" onClick={() => menuPopup({ kind: 'help' })}>
              <BookOpen />
              {t('Quick guide', '使用指南')}
            </button>
            <div className="offline">
              <ShieldCheck />
              <span>
                <strong>{t('Local only', '仅在本机处理')}</strong>
                {t('Your files stay here', '文件不会上传')}
              </span>
            </div>
          </div>
        </aside>
        <div className="workspace">
          <header className="top">
            <button
              className="icon mobile"
              onClick={() => setMenu(true)}
              aria-label={t('Open menu', '打开菜单')}
            >
              <Menu />
            </button>
            <button className="crumb" onClick={() => navigate('review')}>
              <Folder />
              <img src={mark} alt="" />
              <span>{project.title}</span>
              <strong>RowParcel</strong>
            </button>
            <ChevronRight />
            <span>{viewName}</span>
            <div className="top-actions">
              <button
                className="icon undo"
                disabled={!undo}
                title={t('Undo (Ctrl+Z)', '撤销 (Ctrl+Z)')}
                aria-label={t('Undo', '撤销')}
                onClick={() => undo?.()}
              >
                <Undo2 />
              </button>
              <button
                className="icon redo"
                disabled={!redo}
                title={t('Redo (Ctrl+Y)', '重做 (Ctrl+Y)')}
                aria-label={t('Redo', '重做')}
                onClick={() => redo?.()}
              >
                <Redo2 />
              </button>
              <i />
              <button className="language" onClick={switchLanguage}>
                <Languages />
                {t('中文', 'EN')}
              </button>
              <button
                className="icon help"
                onClick={() => show({ kind: 'help' })}
                aria-label={t('Help', '帮助')}
              >
                <HelpCircle />
              </button>
            </div>
          </header>
          <main ref={main}>
            <div className="content">
              <div className="page-heading">
                <div className="title-block">
                  <div className="title-line">
                    <h1>{view === 'review' ? project.title : viewName}</h1>
                    {view === 'review' && (
                      <button
                        className="icon tiny rename"
                        onClick={() => show({ kind: 'rename' })}
                        aria-label={t('Rename project', '重命名项目')}
                      >
                        <Pencil />
                      </button>
                    )}
                    {demo && (
                      <button className="sample" onClick={() => show({ kind: 'help' })}>
                        {t('Sample', '示例')}
                      </button>
                    )}
                  </div>
                  <p>{description[view]}</p>
                </div>
                {['review', 'files'].includes(view) && (
                  <div className="actions">
                    {demo && (
                      <button className="btn mobile-new" onClick={() => show({ kind: 'new' })}>
                        <Plus />
                        {t('New', '新建项目')}
                      </button>
                    )}
                    <button className="btn" onClick={() => show({ kind: 'add' })}>
                      <FolderPlus />
                      {t('Add files', '添加文件')}
                    </button>
                    <button className="btn primary" onClick={() => navigate('delivery')}>
                      <ArrowUpFromLine />
                      {t('Export', '导出')}
                    </button>
                  </div>
                )}
              </div>
              {view === 'review' && (
                <>
                  <Changes />
                  <Review key={token} />
                </>
              )}
              {view === 'files' && <Files key={token} />}
              {view === 'requests' && <Requests />}
              {view === 'rules' && <Rules key={token} />}
              {view === 'delivery' && <Delivery />}
            </div>
          </main>
        </div>
      </div>
      {popup && (
        <Dialogs
          key={popup.kind}
          popup={popup}
          sample={() =>
            perform(t('Preparing sample', '正在准备示例'), async ({ signal }) => {
              const sample = await sampleProject(lang)
              signal?.throwIfAborted()
              start(sample, true)
            })
          }
        />
      )}
      {dropping && (
        <div className="drop-overlay">
          <FolderPlus />
          {t('Drop to review these files', '松开后选择如何导入')}
        </div>
      )}
      {busy && (
        <Modal size="compact" title={busy.title} onClose={() => busy.controller.abort()}>
          <div className="progress">
            <LoaderCircle />
            {busy.total ? (
              <span>
                {busy.done} / {busy.total}
              </span>
            ) : null}
          </div>
          <progress value={busy.done} max={busy.total ?? 1} />
          {busy.path && <p className="dim wrap">{busy.path}</p>}
        </Modal>
      )}
      {error && (
        <Modal
          size="compact"
          title={t('Could not complete this action', '操作未完成')}
          onClose={() => setError('')}
          footer={
            <button className="btn" onClick={() => setError('')}>
              {t('Close', '关闭')}
            </button>
          }
        >
          <p className="wrap" role="alert">
            {error}
          </p>
        </Modal>
      )}
      {notice && (
        <div className="toast" role="status">
          <Check />
          {notice}
          <button
            className="icon tiny"
            onClick={() => setNotice('')}
            aria-label={t('Dismiss', '关闭提示')}
          >
            <X />
          </button>
        </div>
      )}
    </DeskContext.Provider>
  )
}

const root = createRoot(document.getElementById('root')!)
const initialText = translate(langAtStart)
root.render(
  <div className="loading">
    <img src={mark} alt="" /> RowParcel <LoaderCircle />
  </div>,
)
sampleProject(langAtStart)
  .then((initial) => root.render(<App initial={initial} />))
  .catch((e) => {
    root.render(
      <div className="startup">
        <CloudOff />
        <h1>RowParcel</h1>
        <p>
          {initialText(
            'This browser could not open the sample. Open the downloaded HTML locally in a current browser or serve it over HTTPS.',
            '示例无法打开。请在新版浏览器中直接打开离线 HTML，或使用 HTTPS 访问。',
          )}
        </p>
        <p>{errorText(e, langAtStart)}</p>
      </div>,
    )
  })

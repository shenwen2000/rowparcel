import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Copy,
  File as FileIcon,
  FileText,
  Images,
  RotateCcw,
  Search,
  X,
} from 'lucide-react'
import type { Asset, Audit, Decision, Language, Match, Row, Status, Target } from '../model.ts'
import type { Project } from '../project.ts'
import type { ReviewedReply } from '../exchange/receive.ts'
import type { Need } from '../exchange/sheets.ts'
import type { Material, ScanOptions, Source } from '../io/files.ts'
import { imageType } from '../io/inspect.ts'
import { statusText, type Translate } from './helpers.ts'

export type View = 'review' | 'files' | 'requests' | 'rules' | 'delivery'
export type Popup =
  | { kind: 'sheet'; needs: Need[] }
  | { kind: 'reply'; reply: ReviewedReply }
  | { kind: 'new' | 'save' | 'load' | 'help' | 'rename' | 'list' | 'replace' }
  | { kind: 'add'; sources?: Source[]; target?: Target }
  | { kind: 'assign'; assetId?: string; target?: Target }
  | { kind: 'preview'; assetId: string }
  | { kind: 'confirm'; title: string; body: string; label: string; action: () => void }
export interface Desk {
  lang: Language
  t: Translate
  project: Project
  result: Audit
  demo: boolean
  dirty: boolean
  files: Map<string, Material>
  matches: Map<string, Match>
  rows: Map<string, Row>
  unmatched: Match[]
  view: View
  navigate: (v: View) => void
  show: (modal: Popup | null) => void
  note: (message: string) => void
  perform: (title: string, job: (options: ScanOptions) => Promise<void>) => void
  fail: (e: unknown) => void
  start: (project: Project, demo?: boolean, saved?: boolean) => void
  change: (project: Project, label: string, reset?: boolean) => void
  saved: () => void
  markUnsaved: () => void
  decide: (edits: Decision[], reset?: string[], label?: string) => void
  undo: (() => void) | null
  redo: (() => void) | null
  inspectCell: (target: Target | null) => void
  selected: Target | null
}
export const DeskContext = createContext<Desk | null>(null)
export function useDesk() {
  const v = useContext(DeskContext)
  if (!v) throw new Error('Missing workspace.')
  return v
}

export const statusIcons = {
  ready: CircleCheck,
  missing: CircleDashed,
  review: Images,
  invalid: CircleAlert,
}
export function Badge({ status, children }: { status: Status; children?: ReactNode }) {
  const { t } = useDesk()
  return (
    <span className={'badge ' + status}>
      <i />
      {children || statusText(status, t)}
    </span>
  )
}

export function Modal({
  title,
  children,
  onClose,
  size = '',
  footer,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  size?: string
  footer?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { t } = useDesk()
  useEffect(() => {
    const node = ref.current!
    node.showModal()
    const field = node.querySelector<HTMLElement>('[data-first]')
    if (field) field.focus()
    return () => node.close()
  }, [])
  return (
    <dialog
      className={'modal ' + size}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose()
      }}
      aria-label={title}
    >
      <div className="modal-inner">
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label={t('Close', '关闭')} onClick={onClose}>
            <X />
          </button>
        </header>
        <div className="modal-content">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  )
}

export function Thumbnail({ asset, large = false }: { asset?: Asset; large?: boolean }) {
  const { files, t } = useDesk()
  const file = asset && files.get(asset.id)
  const type = file && imageType(file)
  const [state, setState] = useState<{ id: string; url: string } | null>(null)
  useEffect(() => {
    if (!file || !type) {
      setState(null)
      return
    }
    const url = URL.createObjectURL(file.blob.slice(0, file.size, type))
    setState({ id: file.id, url })
    return () => URL.revokeObjectURL(url)
  }, [file, type])
  const url = state && state.id === file?.id && state.url
  return (
    <span className={'thumb' + (large ? ' large' : '') + (asset?.format === 'pdf' ? ' pdf' : '')}>
      {url ? (
        <img
          alt={large ? asset!.path : ''}
          src={url}
          onError={() => setState(null)}
          loading={large ? 'eager' : 'lazy'}
        />
      ) : asset?.format === 'pdf' ? (
        <>
          <FileText />
          <b>PDF</b>
        </>
      ) : asset ? (
        <FileIcon />
      ) : (
        <Images />
      )}
      {large && !url && !type && <small>{t('Image preview unavailable', '无图片预览')}</small>}
    </span>
  )
}

export function Pager({
  n,
  page,
  setPage,
  size,
}: {
  n: number
  page: number
  setPage: (i: number) => void
  size: number
}) {
  const { t } = useDesk()
  if (n <= size) return null
  return (
    <div className="pager">
      <span>
        {page * size + 1}–{Math.min(n, page * size + size)} / {n.toLocaleString()}
      </span>
      <button
        aria-label={t('Previous page', '上一页')}
        className="icon border"
        disabled={!page}
        onClick={() => setPage(page - 1)}
      >
        <ChevronLeft />
      </button>
      <button
        aria-label={t('Next page', '下一页')}
        className="icon border"
        disabled={(page + 1) * size >= n}
        onClick={() => setPage(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  )
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (s: string) => void
  placeholder: string
}) {
  const { t } = useDesk()
  return (
    <label className="search">
      <Search />
      <input
        type="search"
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
      {value && (
        <button
          aria-label={t('Clear search', '清空搜索')}
          className="icon tiny"
          onClick={() => onChange('')}
        >
          <X />
        </button>
      )}
    </label>
  )
}
export function Empty({
  title,
  hint,
  children,
}: {
  title: string
  hint?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Check />
      </div>
      <h3>{title}</h3>
      {hint && <p>{hint}</p>}
      {children}
    </div>
  )
}
export function CopyButton({ value }: { value: string }) {
  const { t, note } = useDesk()
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      note(t('Select the text and copy it with Ctrl+C.', '请选中文字后按 Ctrl+C 复制。'))
    }
  }
  return (
    <button className="btn small" onClick={copy}>
      {copied ? <Check /> : <Copy />}
      {copied ? t('Copied', '已复制') : t('Copy message', '复制文案')}
    </button>
  )
}
export function ResetFile({ id }: { id: string }) {
  const { decide, t } = useDesk()
  return (
    <button
      className="link"
      onClick={() => decide([], [id], t('Automatic matching restored', '已恢复自动匹配'))}
    >
      <RotateCcw />
      {t('Reset', '重置')}
    </button>
  )
}

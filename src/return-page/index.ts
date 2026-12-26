import { checkSheet, packReply, replyBytesLimit, replyFileLimit } from '../exchange/pack.ts'
import type { RequestSheet } from '../exchange/types.ts'
import {
  accepted,
  checkRow,
  collect,
  markCopies,
  summarize,
  type Attachment,
  type RequestRow,
} from './attachments.ts'
import { icon, mark } from './icons.ts'
import { bytes, issueText, specs, type Translate } from './text.ts'
import './styles.css'

const root = document.getElementById('root')!
const perPage = 12
const fold = (s: string) => s.normalize('NFKC').toLowerCase()

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

function button(id: string, run: () => void, className = 'button') {
  const node = el('button', className)
  node.id = id
  node.type = 'button'
  node.addEventListener('click', run)
  return node
}

function save(sheet: RequestSheet, data: Uint8Array<ArrayBuffer>) {
  const owner = Array.from(sheet.owner.normalize('NFKC').replace(/[\p{C}<>:"/\\|?*]/gu, '_'))
    .slice(0, 60)
    .join('')
  const token = sheet.slots[0].token.slice(0, 8).replace(/[^a-z0-9_-]/gi, '_')
  const url = URL.createObjectURL(new Blob([data], { type: 'application/zip' }))
  const link = el('a')
  link.href = url
  link.download = `RowParcel-${owner || 'files'}-${token}-reply.zip`
  link.hidden = true
  document.body.append(link)
  try {
    link.click()
    return link.download
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}

function start(sheet: RequestSheet) {
  const rows: RequestRow[] = sheet.slots.map((slot, index) => ({
    slot,
    index,
    files: [],
    busy: false,
  }))
  const searchKeys = rows.map(({ slot }) => fold([slot.name, slot.entryId, slot.label].join(' ')))
  const t: Translate = (en, zh) => (sheet.lang === 'zh' ? zh : en)
  let page = 0
  let packing = false
  let downloaded = ''
  let zipError = ''
  let warning: { index: number; reason: 'count' | 'limit' } | undefined

  const summary = el('aside', 'summary')
  const stats = el('div', 'stats')
  const download = button('download', exportZip, 'button primary')
  const feedback = el('div')
  feedback.id = 'feedback'
  feedback.setAttribute('role', 'status')
  const live = el('div', 'sr-only')
  live.setAttribute('role', 'status')
  const language = button(
    'language',
    () => {
      sheet.lang = sheet.lang === 'zh' ? 'en' : 'zh'
      zipError = ''
      mount()
      language.focus()
    },
    'button language',
  )
  const search = el('input')
  search.type = 'search'
  search.id = 'search'
  search.addEventListener('input', resetPage)
  const filter = el('select')
  filter.id = 'filter'
  filter.addEventListener('change', resetPage)
  const list = el('div', 'list')
  const pager = el('nav', 'pager')
  const previous = button('previous', () => turn(-1), 'button square')
  const next = button('next', () => turn(1), 'button square')
  const range = el('span')
  previous.append(icon('left'))
  next.append(icon('right'))
  const pagerButtons = el('div', 'page-buttons')
  pagerButtons.append(previous, next)
  pager.append(range, pagerButtons)
  const tools = el('div', 'tools')
  const back = button('back-to-reply', () => {
    summary.scrollIntoView({ block: 'start' })
    download.focus({ preventScroll: true })
  })

  function mount() {
    document.documentElement.lang = sheet.lang === 'zh' ? 'zh-CN' : 'en'
    document.title = t('File request', '补交清单') + ' · RowParcel'
    const nav = el('header', 'bar')
    const top = el('div', 'container')
    const brand = el('div', 'brand')
    brand.append(mark(), 'RowParcel')
    const privacy = el('span', 'privacy')
    privacy.append(icon('privacy'), t('Local only', '仅在本机处理'))
    language.replaceChildren(icon('language'), t('中文', 'English'))
    language.setAttribute('aria-label', t('切换到中文', 'Switch to English'))
    top.append(brand, privacy, language)
    nav.append(top)

    const main = el('main', 'container')
    const intro = el('div', 'intro')
    const title = el('h1')
    if (sheet.owner.trim()) {
      title.append(t('File request for ', ''), el('bdi', '', sheet.owner), t('', ' 的补交清单'))
    } else title.textContent = t('File request', '补交清单')
    intro.append(
      title,
      el(
        'p',
        '',
        t(
          'Add files to each request, then download the ZIP and send it back.',
          '按要求添加文件，下载 ZIP 后手动发回给发起人。',
        ),
      ),
    )
    const work = el('section', 'work')
    work.setAttribute('aria-label', t('Requested files', '待补文件'))
    const field = el('div', 'search')
    search.placeholder = t('Search requests', '搜索补交项')
    search.setAttribute(
      'aria-label',
      t('Search name, ID or requirement', '搜索名称、编号或文件要求'),
    )
    field.append(icon('search'), search)
    filter.setAttribute('aria-label', t('Filter requests', '筛选要求'))
    const selected = filter.value || 'all'
    filter.replaceChildren()
    for (const [value, label] of [
      ['all', t('All requests', '全部要求')],
      ['open', t('Incomplete', '未齐全')],
      ['invalid', t('Needs fixing', '待修正')],
      ['ready', t('Complete', '已齐全')],
    ])
      filter.add(new Option(label, value))
    filter.value = selected
    tools.replaceChildren(field, filter)
    pager.setAttribute('aria-label', t('Request pages', '清单分页'))
    previous.setAttribute('aria-label', t('Previous page', '上一页'))
    next.setAttribute('aria-label', t('Next page', '下一页'))
    back.textContent = t('Back to your reply', '返回回传区')
    work.append(tools, list, pager, back)
    const note = el(
      'p',
      'help',
      t(
        'You can send a partial reply. Each ZIP holds up to 2,000 files that pass the checks.',
        '可以分批提交，每个 ZIP 最多包含 2,000 份合格文件。',
      ),
    )
    summary.setAttribute('aria-label', t('Your reply', '本次回传'))
    summary.replaceChildren(stats, download, note, feedback)
    main.append(intro, summary, work)
    root.replaceChildren(nav, main, live)
    render()
  }

  function resetPage() {
    page = 0
    renderList()
  }

  function turn(change: number) {
    page += change
    renderList()
    tools.scrollIntoView({ block: 'start' })
    list.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
  }

  function dirty() {
    downloaded = ''
    zipError = ''
    warning = undefined
  }

  async function choose(row: RequestRow, files: File[], replace?: Attachment) {
    if (packing || row.busy || !files.length) return
    const position = replace ? row.files.indexOf(replace) : row.files.length
    if (position < 0) return
    const extra = files.length - (replace ? 1 : 0)
    warning = undefined
    if (row.files.length + extra > row.slot.count || (replace && files.length !== 1)) {
      warning = { index: row.index, reason: 'count' }
    } else if (summarize(rows).selected + extra > replyFileLimit) {
      warning = { index: row.index, reason: 'limit' }
    }
    if (warning) {
      renderList()
      return
    }
    dirty()
    row.files.splice(position, replace ? 1 : 0, ...files.map((file) => ({ file, issues: null })))
    row.busy = true
    render()
    try {
      await checkRow(row)
    } finally {
      row.busy = false
      render()
      const { ready, excluded } = summarize([row])
      live.textContent =
        row.slot.label +
        t(`. ${ready} ready, ${excluded} excluded.`, `，合格 ${ready} 份，未打包 ${excluded} 份。`)
    }
  }

  function picker(row: RequestRow, index?: number) {
    const item = index === undefined ? undefined : row.files[index]
    const action = item ? 'replace' : 'add'
    const label = item
      ? t('Replace', '替换')
      : row.slot.count === 1
        ? t('Add file', '添加文件')
        : t('Add files', '添加文件')
    const control = el('label', item ? 'picker replace' : 'picker button')
    control.dataset.action = action
    const field = el('input')
    field.type = 'file'
    field.multiple = !item
    field.id = `${action}-${row.index}-${index ?? 'new'}`
    field.dataset.input = action
    field.disabled = packing || row.busy || (!item && row.files.length >= row.slot.count)
    control.classList.toggle('disabled', field.disabled)
    field.accept = row.slot.extensions
      .map((ext) => '.' + ext.normalize('NFKC').replace(/^\./, ''))
      .join(',')
    field.setAttribute(
      'aria-label',
      [label, item?.file.name, row.slot.entryId, row.slot.label].filter(Boolean).join(' · '),
    )
    field.setAttribute('aria-describedby', 'spec-' + row.index)
    field.addEventListener('change', () => {
      const files = Array.from(field.files ?? [])
      field.value = ''
      void choose(row, files, item)
    })
    control.append(icon(action), label, field)
    return control
  }

  function fileRow(row: RequestRow, item: Attachment, i: number) {
    const checking = item.issues === null
    const failed = !checking && !accepted(item)
    const line = el('li', 'file')
    line.dataset.file = String(i)
    line.dataset.state = checking ? 'checking' : failed ? 'invalid' : 'ready'
    const info = el('div', 'file-info')
    const name = el('div', 'file-name')
    if (row.files.length > 1) name.append(el('span', 'ordinal', String(i + 1)))
    name.append(el('bdi', '', item.file.name), el('small', '', bytes(item.file.size)))
    info.append(name)
    if (failed) info.append(el('p', 'issue', issueText(item, row.slot, t)))
    else
      info.append(el('span', 'sr-only', checking ? t('Checking', '检查中') : t('Ready', '已合格')))
    const actions = el('div', 'file-actions')
    const remove = button(
      `remove-${row.index}-${i}`,
      () => {
        if (packing || row.busy) return
        dirty()
        row.files.splice(i, 1)
        markCopies(row)
        render()
        const target =
          document.getElementById(`remove-${row.index}-${i}`) ??
          document.getElementById(`add-${row.index}-new`) ??
          search
        target.focus({ preventScroll: true })
        live.textContent = t('Removed ', '已移除 ') + item.file.name
      },
      'remove',
    )
    remove.dataset.action = 'remove'
    remove.disabled = row.busy || packing
    remove.title = t('Remove', '移除')
    remove.setAttribute('aria-label', remove.title + ' ' + item.file.name)
    remove.append(icon('remove'))
    actions.append(picker(row, i), remove)
    line.append(icon(checking ? 'clock' : failed ? 'alert' : 'check'), info, actions)
    return line
  }

  function renderRow(row: RequestRow) {
    const { slot, index, files } = row
    const { ready, excluded } = summarize([row])
    const card = el('article', 'request')
    card.dataset.slot = String(index)
    card.dataset.entryId = slot.entryId
    card.dataset.ruleId = slot.ruleId
    card.dataset.state = row.busy
      ? 'checking'
      : excluded
        ? 'invalid'
        : ready === slot.count
          ? 'ready'
          : 'open'
    const head = el('div', 'head')
    const info = el('div', 'info')
    const title = el('h2')
    title.id = 'title-' + index
    title.tabIndex = -1
    title.append(el('bdi', '', slot.name || slot.entryId))
    if (slot.name && slot.entryId !== slot.name) title.append(el('code', '', slot.entryId))
    card.setAttribute('aria-labelledby', title.id)
    const spec = el('p', 'spec')
    spec.id = 'spec-' + index
    spec.append(el('strong', '', slot.label), ' · ', specs(slot, t))
    info.append(title, spec)
    if (slot.replacing > 0) {
      info.append(
        el(
          'p',
          'replacing',
          t(
            slot.replacing === 1
              ? '1 previous file failed validation'
              : `${slot.replacing} previous files failed validation`,
            `原有 ${slot.replacing} 份文件不合格`,
          ),
        ),
      )
    }
    const actions = el('div', 'actions')
    const amount = el('span', 'amount')
    if (row.busy) amount.append(icon('clock'), t('Checking…', '检查中…'))
    else {
      if (excluded || ready === slot.count) amount.append(icon(excluded ? 'alert' : 'check'))
      amount.append(
        `${ready} / ${slot.count}`,
        el('span', 'sr-only', t(' files ready', ' 份已合格')),
      )
    }
    actions.append(amount)
    if (files.length < slot.count) actions.append(picker(row))
    head.append(info, actions)
    card.append(head)
    if (files.length) {
      const group = el('ol', 'files')
      for (const [i, item] of files.entries()) group.append(fileRow(row, item, i))
      card.append(group)
    }
    if (warning?.index === row.index) {
      const remaining = slot.count - files.length
      const issue = el(
        'p',
        'warning',
        warning.reason === 'limit'
          ? t(
              'The selection would exceed 2,000 files. Choose fewer files.',
              '选择后将超过 2,000 份文件，请减少数量。',
            )
          : remaining
            ? t(
                `Only ${remaining} more can fit here. Choose fewer files.`,
                `此项还可添加 ${remaining} 份，请减少选择数量。`,
              )
            : t(
                'This request is full. Replace or remove a file first.',
                '这项已满，请先替换或移除文件。',
              ),
      )
      issue.setAttribute('role', 'alert')
      card.append(issue)
    }
    card.addEventListener('dragover', (event) => {
      if (!event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      if (!packing && !row.busy) card.classList.add('over')
    })
    card.addEventListener('dragleave', (event) => {
      if (!(event.relatedTarget instanceof Node && card.contains(event.relatedTarget)))
        card.classList.remove('over')
    })
    card.addEventListener('drop', (event) => {
      event.preventDefault()
      card.classList.remove('over')
      void choose(row, Array.from(event.dataTransfer?.files ?? []))
    })
    return card
  }

  function renderList() {
    const focused = document.activeElement
    const query = fold(search.value.trim())
    const matches = rows.filter((row) => {
      if (!searchKeys[row.index].includes(query)) return false
      if (filter.value === 'all') return true
      const { ready, requested, excluded } = summarize([row])
      if (filter.value === 'invalid') return excluded > 0
      if (filter.value === 'open') return ready !== requested
      return ready === requested
    })
    page = Math.min(page, Math.max(0, Math.ceil(matches.length / perPage) - 1))
    const start = page * perPage
    const slice = matches.slice(start, start + perPage)
    list.replaceChildren(...slice.map(renderRow))
    if (!slice.length) {
      const empty = el('div', 'empty')
      const clear = button('clear', () => {
        search.value = ''
        filter.value = 'all'
        resetPage()
        search.focus()
      })
      clear.textContent = t('Clear filters', '清除筛选')
      empty.append(el('p', '', t('No matching requests', '没有匹配的要求')), clear)
      list.append(empty)
    }
    pager.hidden = !matches.length
    pagerButtons.hidden = matches.length <= perPage
    previous.disabled = !page
    next.disabled = start + perPage >= matches.length
    const n = matches.length
    const shown = `${start + 1}–${start + slice.length}`
    range.textContent =
      n > perPage
        ? t(`${shown} of ${n} requests`, `第 ${shown} 项，共 ${n} 项`)
        : t(n === 1 ? '1 request' : `${n} requests`, `共 ${n} 项`)
    if (focused instanceof HTMLElement && focused.id && !focused.isConnected) {
      const found = document.getElementById(focused.id)
      const fallback = focused.closest('article')?.querySelector('h2')
      const target =
        found && !found.matches(':disabled')
          ? found
          : (document.getElementById(fallback?.id ?? '') ?? search)
      target.focus({ preventScroll: true })
    }
  }

  function render() {
    const { requested, ready, excluded, bytes: size, busy } = summarize(rows)
    const oversized = size > replyBytesLimit
    const heading = el('h2', 'summary-title')
    heading.append(icon('parcel'), t('Your reply', '本次回传'))
    const count = el('div', 'count')
    const number = el('b', '', String(ready))
    number.id = 'ready-count'
    count.append(number, ' / ' + requested, el('span', '', t('files ready', '份已合格')))
    const progress = el('progress')
    progress.max = requested
    progress.value = ready
    progress.setAttribute('aria-label', t('Ready files', '已合格文件'))
    const details = el('dl', 'details')
    details.append(
      el('dt', '', t('Still needed', '还需补交')),
      el('dd', '', String(requested - ready)),
      el('dt', '', t('Excluded', '未打包')),
      el('dd', excluded ? 'bad' : '', String(excluded)),
      el('dt', '', t('Total size', '文件总计')),
      el('dd', oversized ? 'bad' : '', bytes(size) + ' / 128 MiB'),
    )
    stats.replaceChildren(heading, count, progress, details)
    language.disabled = packing
    download.disabled = !ready || busy || packing || oversized
    back.hidden = download.disabled
    download.replaceChildren(
      icon('download'),
      packing ? t('Packing…', '打包中…') : t('Download ZIP', '下载 ZIP'),
    )
    feedback.className = ''
    feedback.replaceChildren()
    if (zipError || oversized) {
      feedback.className = 'error'
      feedback.textContent =
        zipError ||
        t(
          'Over 128 MiB. Remove some files and send them separately.',
          '文件总计超过 128 MiB，请移除部分文件后分批发送。',
        )
    } else if (downloaded) {
      feedback.className = 'success'
      feedback.append(
        icon('check'),
        el('strong', '', t('Download started', '已开始下载')),
        el('bdi', '', downloaded),
        el(
          'p',
          '',
          t('Send this ZIP back to the requester yourself.', '请将下载的 ZIP 手动发回给发起人。'),
        ),
      )
    }
    renderList()
  }

  async function exportZip() {
    if (packing || download.disabled) return
    dirty()
    packing = true
    render()
    try {
      downloaded = save(sheet, await packReply(sheet, collect(rows)))
    } catch (error) {
      zipError =
        error instanceof Error ? error.message : t('Could not create the ZIP.', '无法生成 ZIP。')
    } finally {
      packing = false
      render()
      download.focus({ preventScroll: true })
    }
  }

  // Prevent accidental navigation when files miss their drop target.
  for (const name of ['dragover', 'drop']) {
    document.addEventListener(name, (event) => {
      if ((event as DragEvent).dataTransfer?.types.includes('Files')) event.preventDefault()
    })
  }
  mount()
}

try {
  const data: unknown = JSON.parse(document.getElementById('request')?.textContent ?? '')
  start(checkSheet(data))
} catch {
  root.replaceChildren(
    el(
      'main',
      'container fatal',
      'This request could not be opened. Ask the sender for a new copy. 无法打开补交清单，请联系发起人重新发送。',
    ),
  )
}

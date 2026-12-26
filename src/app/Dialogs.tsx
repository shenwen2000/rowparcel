import { useRef, useState } from 'react'
import {
  Archive,
  ArrowRight,
  Check,
  Download,
  FileJson,
  FolderOpen,
  HardDrive,
  Play,
  ShieldCheck,
} from 'lucide-react'
import { archiveLimit } from '../io/files.ts'
import { backup, backupLimit, restore, serialize } from '../project.ts'
import { ListImport, AddFiles } from './Import.tsx'
import { Assignment, Preview } from './Files.tsx'
import { RequestDialog, ReplyDialog } from './Exchange.tsx'
import { Modal, type Popup, useDesk } from './desk.tsx'
import { bytesLabel, download } from './helpers.ts'

export function Dialogs({ popup, sample }: { popup: Popup; sample: () => void }) {
  const { project, result, show, change, t, start, perform, saved, fail, note } = useDesk()
  const [name, setName] = useState(project.title)
  const picker = useRef<HTMLInputElement>(null)
  const close = () => show(null)
  const cancel = (
    <button className="btn" onClick={close}>
      {t('Cancel', '取消')}
    </button>
  )
  const read = (f: File) =>
    perform(t('Opening project', '正在打开项目'), async (options) => {
      if (f.size > archiveLimit)
        throw new Error(t('Project exceeds 256 MiB.', '项目超过 256 MiB。'))
      const p = await restore(new Uint8Array(await f.arrayBuffer()), options)
      options.signal?.throwIfAborted()
      start({ ...p, batchId: p.batchId ?? crypto.randomUUID() }, false, true)
    })
  switch (popup.kind) {
    case 'sheet':
      return <RequestDialog needs={popup.needs} />
    case 'reply':
      return <ReplyDialog reply={popup.reply} />
    case 'new':
    case 'list':
      return <ListImport replace={popup.kind === 'list'} />
    case 'add':
      return <AddFiles target={popup.target} sources={popup.sources} />
    case 'assign':
      return <Assignment assetId={popup.assetId} target={popup.target} />
    case 'preview':
      return <Preview id={popup.assetId} />
    case 'load':
      return (
        <Modal title={t('Open project', '打开项目')} onClose={close}>
          <p>
            {t(
              'Open a saved project or a full backup. To check a new spreadsheet, create a project.',
              '打开项目文件或完整备份。要核对一份新的清单，请新建项目。',
            )}
          </p>
          <input
            type="file"
            hidden
            ref={picker}
            accept=".json,.zip"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) read(f)
              e.target.value = ''
            }}
          />
          <button
            className="drop-zone"
            onClick={() => picker.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const f = e.dataTransfer.files[0]
              if (f) read(f)
            }}
          >
            <FolderOpen />
            <strong>{t('Choose a project file', '选择项目文件')}</strong>
            <span>.rowparcel.json · .rowparcel.zip</span>
          </button>
          <button className="link" onClick={sample}>
            <Play />
            {t('Open the sample project', '打开示例项目')}
          </button>
        </Modal>
      )
    case 'save': {
      const total = project.files.reduce((n, file) => n + file.size, 0)
      const saveMeta = () => {
        try {
          download(
            project.title + '.rowparcel.json',
            serialize(project, result),
            'application/json',
          )
          saved()
          close()
          note(t('Project prepared. Keep the source files.', '项目文件已生成，请保留原始文件。'))
        } catch (e) {
          fail(e)
        }
      }
      const saveBackup = () =>
        perform(t('Creating full backup', '正在生成完整备份'), async (options) => {
          const body = await backup(project, options)
          options.signal?.throwIfAborted()
          download(project.title + '.rowparcel.zip', body, 'application/zip')
          saved()
          close()
          note(t('Full backup prepared', '完整备份已生成'))
        })
      return (
        <Modal title={t('Save project', '保存项目')} onClose={close}>
          <p>
            {t(
              'Keep your work on this device. Nothing is saved automatically.',
              '文件保存在本机。关闭页面前请手动保存。',
            )}
          </p>
          <div className="save-options">
            <button onClick={saveMeta}>
              <FileJson />
              <span>
                <strong>{t('Project only', '仅保存项目')} · JSON</strong>
                {t(
                  'List, rules, file references and decisions. Keep the source folder and any reply ZIPs to reattach later.',
                  '保存清单、规则、文件标识和手动选择。请保留原始文件夹及回传 ZIP，重开时需重新添加。',
                )}
              </span>
              <Download />
            </button>
            <button onClick={saveBackup} disabled={total > backupLimit || !project.files.length}>
              <Archive />
              <span>
                <strong>{t('Full backup', '完整备份')} · ZIP</strong>
                {t(
                  'Contains all source files, including ignored and unmatched files.',
                  '包含所有原始文件，包括已忽略和未匹配的文件。',
                )}{' '}
                {bytesLabel(total)} / 128 MiB
              </span>
              <Download />
            </button>
          </div>
          <p className="warning">
            {t(
              'Both formats contain project data and names. Use Export to deliver only complete rows.',
              '两种保存方式都含项目数据和名称。只交付齐件内容请用导出。',
            )}
          </p>
        </Modal>
      )
    }
    case 'rename': {
      const rename = () => {
        if (name.trim()) {
          change({ ...project, title: name.trim() }, t('Project renamed', '项目已重命名'))
          close()
        }
      }
      return (
        <Modal
          title={t('Rename project', '重命名项目')}
          onClose={close}
          footer={
            <>
              {cancel}
              <button className="btn primary" onClick={rename} disabled={!name.trim()}>
                <Check />
                {t('Save', '保存')}
              </button>
            </>
          }
        >
          <label className="field">
            {t('Project name', '项目名称')}
            <input
              data-first
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) rename()
              }}
            />
          </label>
        </Modal>
      )
    }
    case 'confirm':
      return (
        <Modal
          title={popup.title}
          onClose={close}
          footer={
            <>
              {cancel}
              <button
                className="btn primary"
                onClick={() => {
                  close()
                  popup.action()
                }}
              >
                {popup.label}
              </button>
            </>
          }
        >
          <p>{popup.body}</p>
        </Modal>
      )
    case 'help':
      return (
        <Modal
          title={t('How RowParcel works', '如何使用齐件')}
          onClose={close}
          size="wide"
          footer={
            <>
              <button className="btn" onClick={sample}>
                <Play />
                {t('Reload sample', '重新载入示例')}
              </button>
              <button className="btn primary" onClick={() => show({ kind: 'new' })}>
                {t('New project', '新建项目')}
                <ArrowRight />
              </button>
            </>
          }
        >
          <div className="help">
            <h3>{t('1. Start with a list', '1. 导入清单')}</h3>
            <p>
              {t(
                'Choose New project, then import a CSV, TSV or XLSX file. You can also paste IDs, one per line. Pick a template or edit the rules.',
                '新建项目，导入 CSV、TSV 或 XLSX 清单，也可粘贴每行一个的编号。选用模板或按需要编辑规则。',
              )}
            </p>
            <h3>{t('2. Match a folder', '2. 选择文件夹')}</h3>
            <p>
              {t(
                'Use a code such as ST-101 in a filename or directory. The catalog template expects a cover, a detail photo and a PDF spec sheet.',
                '在文件名或目录名中放入 ST-101 这样的编号。商品上架模板需要主图、详情图和 PDF 规格书。',
              )}
            </p>
            <code>ST-101_cover.jpg · ST-101_detail.jpg · ST-101_spec.pdf</code>
            <h3>{t('3. Resolve issues', '3. 处理问题')}</h3>
            <p>
              {t(
                'Click a cell to compare versions, reassign a file or add a missing one. In the sample, try keeping one lamp photo. Find the missing kettle sheet in Files.',
                '点击单元格对比版本、改配或补件。试试在示例中保留一张台灯主图，再去文件页找出水壶缺少的规格书。',
              )}
            </p>
            <h3>{t('4. Save or deliver', '4. 保存或交付')}</h3>
            <p>
              {t(
                'Save a project to resume later. Export puts only complete rows in the ZIP. Reports and messages are downloaded separately.',
                '保存项目方便下次补件。导出 ZIP 只含齐件行。问题报告和补件文案可以单独下载。',
              )}
            </p>
            <div className="privacy-line">
              <HardDrive />
              {t(
                'All checks run locally. No account, uploads or analytics.',
                '所有核对都在本机进行，无账号、无上传、无数据统计。',
              )}
            </div>
            <p className="dim">
              <ShieldCheck />{' '}
              {t(
                'Headers and dimensions are checked. Content quality, file safety and document validity still need your review.',
                '工具检查文件头和像素尺寸。内容质量、文件安全和文档有效性仍需自行确认。',
              )}
            </p>
            <details>
              <summary>RowParcel v0.1.0 · MIT · {t('Third-party notices', '第三方许可')}</summary>
              <pre>{document.getElementById('notices')?.textContent}</pre>
            </details>
          </div>
        </Modal>
      )
  }
}

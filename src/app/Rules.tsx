import { useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Download,
  FilePenLine,
  Plus,
  Trash2,
} from 'lucide-react'
import { checkRecipe } from '../engine/index.ts'
import type { Recipe, Rule } from '../model.ts'
import { TemplatePicker } from './Import.tsx'
import { errorText, ruleInfo, saveJSON } from './helpers.ts'
import { Modal, useDesk } from './desk.tsx'

type Draft = Omit<Rule, 'keywords' | 'extensions'> & { keywords: string; extensions: string }
function draft(rule: Rule): Draft {
  return { ...rule, keywords: rule.keywords.join(', '), extensions: rule.extensions.join(', ') }
}
function split(s: string) {
  return s
    .split(/[,，\n]/)
    .map((w) => w.trim())
    .filter(Boolean)
}
function parse(r: Draft): Rule {
  return { ...r, keywords: split(r.keywords), extensions: split(r.extensions) }
}

export function Rules() {
  const { t, lang, project, show, change, fail } = useDesk()
  const [editing, setEditing] = useState(false)
  const [picker, setPicker] = useState(false)
  const [preset, setPreset] = useState<Recipe>(project.recipe)
  const [name, setName] = useState(project.recipe.name)
  const [rules, setRules] = useState(() => project.recipe.rules.map(draft))
  const [open, setOpen] = useState(0)
  const [error, setError] = useState('')
  const [fromTemplate, setFromTemplate] = useState(false)
  function load(recipe: Recipe, reset = false) {
    setEditing(true)
    setName(recipe.name)
    setRules(recipe.rules.map(draft))
    setOpen(0)
    setFromTemplate(reset)
    setError('')
  }
  const apply = () => {
    try {
      const recipe = checkRecipe({ name, version: 1, rules: rules.map(parse) })
      const valid = new Set(recipe.rules.map((r) => r.id))
      const decisions = project.decisions.filter(
        (d) => !d.target || (!fromTemplate && valid.has(d.target.ruleId)),
      )
      const removed = project.decisions.length - decisions.length
      const commit = () => {
        try {
          change({ ...project, recipe, decisions }, t('Rules applied', '验收规则已生效'))
          setEditing(false)
        } catch (e) {
          fail(e)
        }
      }
      if (removed)
        show({
          kind: 'confirm',
          title: t('Reset manual assignments?', '重置手动归属？'),
          body: t(
            `${removed} file assignments will return to automatic matching. You can undo this change.`,
            `会将 ${removed} 份文件恢复为自动匹配，此操作可撤销。`,
          ),
          label: t('Apply rules', '应用规则'),
          action: commit,
        })
      else commit()
    } catch (e) {
      setError(errorText(e, lang))
    }
  }
  function edit(i: number, patch: Partial<Draft>) {
    setRules((prev) => prev.map((r, index) => (index === i ? { ...r, ...patch } : r)))
    setError('')
  }
  function move(i: number, direction: number) {
    const next = rules.slice()
    next.splice(i + direction, 0, ...next.splice(i, 1))
    setRules(next)
    setOpen(i + direction)
  }
  const numFields = [
    ['min', t('Min files', '至少几份')],
    ['max', t('Max files', '最多几份')],
    ['minWidth', t('Min width (px)', '最小宽度 (px)')],
    ['minHeight', t('Min height (px)', '最小高度 (px)')],
    ['maxBytes', t('Max size (bytes)', '大小上限 (字节)')],
  ] as const
  return (
    <div className="section narrow-section">
      <div className="tool-row">
        {!editing ? (
          <h2>{project.recipe.name}</h2>
        ) : (
          <label className="field grow">
            {t('Template name', '模板名称')}
            <input value={name} onChange={(e) => setName(e.target.value)} />
          </label>
        )}
        <div className="toolbar-group">
          {!editing && (
            <button
              className="btn"
              onClick={() => saveJSON(project.recipe.name + '.rules.json', project.recipe)}
            >
              <Download />
              {t('Save rules', '保存规则')}
            </button>
          )}
          <button
            className="btn"
            onClick={() => {
              setPreset(project.recipe)
              setPicker(true)
            }}
          >
            {t('Templates', '选择模板')}
            <ChevronDown />
          </button>
          {!editing && (
            <button className="btn primary" onClick={() => load(project.recipe)}>
              <FilePenLine />
              {t('Edit rules', '编辑规则')}
            </button>
          )}
        </div>
      </div>
      <div className="rules">
        {!editing
          ? project.recipe.rules.map((rule, i) => (
              <article className="rule" key={rule.id}>
                <header>
                  <span className="index">{String(i + 1).padStart(2, '0')}</span>
                  <strong>{rule.name}</strong>
                  <small>{ruleInfo(rule, t)}</small>
                </header>
                <div className="tags">
                  {rule.keywords.length ? (
                    rule.keywords.map((kw, k) => <code key={k}>{kw}</code>)
                  ) : (
                    <span>
                      {t(
                        'Match by file type. No keyword required.',
                        '按文件格式匹配，无需关键词。',
                      )}
                    </span>
                  )}
                </div>
              </article>
            ))
          : rules.map((rule, i) => (
              <article className="rule" key={rule.id}>
                <header>
                  <button
                    className="grow"
                    aria-expanded={open === i}
                    onClick={() => setOpen(open === i ? -1 : i)}
                  >
                    <span className="index">{String(i + 1).padStart(2, '0')}</span>
                    {rule.name || t('Untitled', '未命名')}
                    <ChevronDown />
                  </button>
                  <button
                    className="icon"
                    aria-label={t('Move up', '上移')}
                    disabled={i === 0}
                    onClick={() => move(i, -1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    className="icon"
                    aria-label={t('Move down', '下移')}
                    disabled={i === rules.length - 1}
                    onClick={() => move(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    className="icon"
                    aria-label={t('Remove rule', '移除规则')}
                    disabled={rules.length === 1}
                    onClick={() => {
                      setRules(rules.filter((_, k) => k !== i))
                      setOpen(0)
                    }}
                  >
                    <Trash2 />
                  </button>
                </header>
                {open === i && (
                  <div className="rule-form">
                    <div className="field-row">
                      <label className="field grow">
                        {t('Category', '类别名称')}
                        <input
                          value={rule.name}
                          onChange={(e) => edit(i, { name: e.target.value })}
                        />
                      </label>
                      <label className="field grow">
                        {t('Extensions', '允许的后缀')}
                        <input
                          placeholder="jpg, jpeg, png"
                          value={rule.extensions}
                          onChange={(e) => edit(i, { extensions: e.target.value })}
                        />
                      </label>
                    </div>
                    <label className="field">
                      {t('Filename or folder keywords', '文件名或目录关键词')}
                      <input
                        value={rule.keywords}
                        placeholder="cover, main, 主图"
                        onChange={(e) => edit(i, { keywords: e.target.value })}
                      />
                    </label>
                    <p className="dim">
                      {t(
                        'Separate alternatives with commas. Empty extensions allow any file type. Blank keywords use extension matching.',
                        '多个选项用逗号分隔。后缀留空接受所有格式，关键词留空按格式匹配。',
                      )}
                    </p>
                    <div className="num-grid">
                      {numFields.map(([key, label]) => (
                        <label key={key} className="field">
                          {label}
                          <input
                            type="number"
                            step={1}
                            min={key === 'min' ? 0 : 1}
                            value={Number.isNaN(rule[key]) ? '' : (rule[key] ?? '')}
                            placeholder="—"
                            onChange={(e) =>
                              edit(i, {
                                [key]:
                                  e.target.value === '' && key !== 'min' && key !== 'max'
                                    ? undefined
                                    : e.target.valueAsNumber,
                              })
                            }
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </article>
            ))}
      </div>
      {editing && (
        <>
          <button
            className="btn"
            disabled={rules.length >= 128}
            onClick={() => {
              setRules([
                ...rules,
                {
                  id: 'custom-' + crypto.randomUUID(),
                  name: '',
                  keywords: '',
                  extensions: '',
                  min: 1,
                  max: 1,
                },
              ])
              setOpen(rules.length)
            }}
          >
            <Plus />
            {t('Add requirement', '添加材料类别')}
          </button>
          {error && (
            <p role="alert" className="error-box">
              {error}
            </p>
          )}
          <div className="form-footer">
            <button className="btn" onClick={() => setEditing(false)}>
              {t('Cancel', '取消')}
            </button>
            <button className="btn primary" onClick={apply}>
              <Check />
              {t('Apply rules', '应用规则')}
            </button>
          </div>
        </>
      )}
      <div className="guide">
        <h3>{t('How files are matched', '文件如何匹配')}</h3>
        <p>
          {t(
            'A row ID or alias and a category keyword can be in the filename or parent folders. Use spaces, hyphens or underscores around codes.',
            '编号或别名和材料关键词可以出现在文件名或上级目录里。编号旁建议使用空格、连字符或下划线。',
          )}
        </p>
        <code>ST-101_cover.jpg　·　ST-101/主图.png　·　cover/ST-101.jpg</code>
        <p>
          {t(
            'Keywords take precedence over file type. Overlapping matches need review. A minimum of zero makes a category optional, but attached files must pass validation.',
            '关键词优先于后缀，多重匹配需要确认。最少数量为 0 表示可选，已归入的文件仍须通过检查。',
          )}
        </p>
        <p>
          {t(
            'Checks read file headers and stored dimensions. They cannot verify image quality or whether every page opens.',
            '检查基于文件头与存储的像素尺寸，图片清晰度和文档能否完整打开需自行确认。',
          )}
        </p>
      </div>
      {picker && (
        <Modal
          title={t('Choose a template', '选择模板')}
          onClose={() => setPicker(false)}
          footer={
            <>
              <button className="btn" onClick={() => setPicker(false)}>
                {t('Cancel', '取消')}
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  load(preset, true)
                  setPicker(false)
                }}
              >
                {t('Use template', '使用模板')}
              </button>
            </>
          }
        >
          <TemplatePicker value={preset} onChange={setPreset} />
          <p className="dim">
            {t(
              'This replaces the draft. Review and apply to update the checklist.',
              '将替换当前草稿。检查无误后点击应用规则，核对表才会更新。',
            )}
          </p>
        </Modal>
      )}
    </div>
  )
}

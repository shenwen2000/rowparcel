import type { RequestSlot } from '../exchange/types.ts'
import type { Attachment, Issue } from './attachments.ts'

export type Translate = (en: string, zh: string) => string

export function bytes(size: number) {
  if (size < 1024) return size + ' B'
  if (size < 1024 * 1024) return +(size / 1024).toFixed(1) + ' KiB'
  return +(size / 1024 / 1024).toFixed(1) + ' MiB'
}

function pixels(slot: RequestSlot, t: Translate) {
  const { minWidth: w, minHeight: h } = slot
  if (w && h) return `≥ ${w} × ${h} px`
  if (w) return t('Width', '宽') + ` ≥ ${w} px`
  if (h) return t('Height', '高') + ` ≥ ${h} px`
  return ''
}

export function specs(slot: RequestSlot, t: Translate) {
  return [
    slot.extensions.length ? slot.extensions.join(', ').toUpperCase() : t('Any format', '任意格式'),
    pixels(slot, t),
    slot.maxBytes && '≤\u00a0' + bytes(slot.maxBytes).replace(' ', '\u00a0'),
  ]
    .filter(Boolean)
    .join(' · ')
}

export function issueText(item: Attachment, slot: RequestSlot, t: Translate): string {
  if (item.duplicateOf !== undefined) {
    const earlier = item.duplicateOf + 1
    return t(
      `Same content as file ${earlier}. This copy is excluded.`,
      `内容与第 ${earlier} 份相同，重复文件不打包。`,
    )
  }
  const messages: Record<Issue, string> = {
    unsafe: t('Rename the file using a short, plain filename.', '请改用较短、无特殊符号的文件名。'),
    oversize: t(
      'This file alone exceeds the 128 MiB reply limit.',
      '单个文件已超过回传包的 128 MiB 上限。',
    ),
    unreadable: t('Cannot read this file. Choose it again.', '无法读取文件，请重新选择。'),
    empty: t('Empty file.', '文件为空。'),
    extension: t('Wrong file type.', '文件格式不符合要求。'),
    signature: t('The contents do not match the file extension.', '文件内容与扩展名不符。'),
    size: t('File size exceeds the limit.', '文件大小超过限制。'),
    dimensions: t('Cannot read the image dimensions.', '无法读取图片尺寸。'),
    resolution: t('Image is too small.', '图片尺寸不足。'),
  }
  const issues = item.issues ?? []
  if (issues.includes('empty')) return messages.empty
  if (issues.includes('extension')) {
    const formats = slot.extensions.join(', ').toUpperCase()
    return messages.extension + t(' Choose ', ' 请选择 ') + formats + t('.', '。')
  }
  return issues.map((issue) => messages[issue]).join(t(' ', ''))
}

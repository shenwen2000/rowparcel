import type { Language, Recipe, Rule } from './model.ts'

export const templateNames = ['catalog', 'course', 'portraits', 'receipts', 'single'] as const
export type TemplateName = (typeof templateNames)[number]
export function template(name: TemplateName, lang: Language): Recipe {
  const t = (en: string, zh: string) => (lang === 'zh' ? zh : en)
  const photos = ['jpg', 'jpeg', 'png', 'webp']
  const rule = (
    id: string,
    label: string,
    keywords: string[],
    extensions: string[],
    extra: Partial<Rule> = {},
  ): Rule => ({ id, name: label, keywords, extensions, min: 1, max: 1, ...extra })
  const recipe = (name: string, ...rules: Rule[]): Recipe => ({ version: 1, name, rules })
  switch (name) {
    case 'catalog':
      return recipe(
        t('Product catalog', '商品上架'),
        rule(
          'cover',
          t('Cover', '主图'),
          ['cover', 'main', 'hero', 'front', '主图', '封面', '正面', 'utama'],
          photos,
          { minWidth: 800, minHeight: 800 },
        ),
        rule(
          'detail',
          t('Details', '详情图'),
          [
            'detail',
            'details',
            'side',
            'back',
            'gallery',
            '细节',
            '详情',
            '侧面',
            '背面',
            'butiran',
          ],
          photos,
          { max: 6, minWidth: 400, minHeight: 400 },
        ),
        rule(
          'spec',
          t('Spec sheet', '规格书'),
          ['spec', 'specs', 'manual', 'datasheet', 'guide', '规格', '说明', '手册', 'panduan'],
          ['pdf'],
        ),
      )
    case 'course':
      return recipe(
        t('Class submissions', '课程作业'),
        rule('report', t('Report', '报告'), [], ['pdf', 'doc', 'docx', 'odt']),
        rule('materials', t('Source files', '源文件'), [], ['zip', '7z', 'tar', 'gz'], { max: 2 }),
      )
    case 'portraits':
      return recipe(
        t('Team directory', '团队名录'),
        rule('portrait', t('Portrait', '头像'), [], photos, { minWidth: 300, minHeight: 300 }),
        rule('bio', t('Bio', '简介'), [], ['txt', 'md', 'docx', 'pdf'], {
          maxBytes: 2 * 1024 * 1024,
        }),
      )
    case 'receipts':
      return recipe(
        t('Expense records', '报销凭证'),
        rule(
          'receipt',
          t('Receipt', '收据'),
          ['receipt', 'invoice', '发票', '收据', 'resit'],
          [...photos, 'pdf'],
          { max: 10 },
        ),
        rule(
          'proof',
          t('Payment proof', '付款凭证'),
          ['proof', 'payment', 'paid', '转账', '付款', 'bayaran'],
          [...photos, 'pdf'],
          { max: 5 },
        ),
      )
    case 'single':
      return recipe(t('One file per ID', '每行一份文件'), rule('file', t('File', '文件'), [], []))
  }
}
export const sampleCSV =
  'ID,Name,Owner,Aliases\r\n0001,Table lamp,Jun,台灯|lamp\r\n0002,Oak stool,Mia,木凳|stool\r\n0003,Milk jug,Jun,奶壶|jug\r\n'

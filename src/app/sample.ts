import { illustration } from './art.ts'
import { scan, type Source } from '../io/files.ts'
import type { Entry, Language } from '../model.ts'
import type { Project } from '../project.ts'
import { template } from '../templates.ts'

const products = [
  ['Halo table lamp', '光环台灯'],
  ['Loop chair', '弧背椅'],
  ['Arc kettle', '弧形水壶'],
  ['Step stool', '橡木圆凳'],
  ['Pebble clock', '卵石座钟'],
  ['Fold vase', '折纹花瓶'],
  ['Wave radio', '复古收音机'],
  ['Dune mug', '沙丘马克杯'],
  ['Drift bottle', '漂流随行杯'],
  ['Luma pendant', '琥珀吊灯'],
  ['Rail bench', '长木凳'],
  ['Sage planter', '陶土花盆'],
]
const owners = [
  'Mika',
  'Ethan',
  'Yuna',
  'Ethan',
  'Mika',
  'Ethan',
  'Yuna',
  'Ethan',
  'Mika',
  'Yuna',
  'Mika',
  'Yuna',
]
function entries(lang: Language): Entry[] {
  return products.map(([en, zh], i) => ({
    id: 'ST-' + (101 + i),
    name: lang === 'en' ? en : zh,
    owner: owners[i],
    aliases: [],
  }))
}

async function picture(i: number, variant: Parameters<typeof illustration>[1], size: number) {
  const image = new Image()
  const svg = illustration(i, variant)
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  canvas.getContext('2d')!.drawImage(image, 0, 0, size, size)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => {
        canvas.width = canvas.height = 0
        if (blob) resolve(blob)
        else reject(new Error('Unable to generate sample images.'))
      },
      'image/jpeg',
      0.92,
    ),
  )
}

/** A separate photo for the offline two-person walkthrough. Uses no project files. */
export function practicePhoto() {
  return picture(4, 'alternate', 1200)
}

/** A real one-page, ASCII-only PDF for each fictional product. */
export function sheet(id: string, name: string, rev = 1) {
  const content = `0.08 0.29 0.24 rg 0 710 612 82 re f
1 1 1 rg BT /F1 19 Tf 48 744 Td (Studio collection    /    Product sheet) Tj ET
0.12 0.18 0.15 rg BT /F1 32 Tf 48 625 Td (${name}) Tj 0 -46 Td /F1 16 Tf (${id}   /   Revision 0${rev}) Tj ET
0.4 0.45 0.42 rg BT /F1 12 Tf 48 495 Td (Packaging) Tj 190 0 Td (One item per box) Tj ET
BT /F1 12 Tf 48 462 Td (Collection) Tj 190 0 Td (Home and living) Tj ET
BT /F1 12 Tf 48 429 Td (Included assets) Tj 190 0 Td (Cover, detail, product sheet) Tj ET
BT /F1 11 Tf 48 55 Td (RowParcel  /  Sample data for offline testing) Tj ET\n`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 4 0 R >> >> >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream',
  ]
  let pdf = '%PDF-1.4\n',
    xref = 'xref\n0 6\n0000000000 65535 f \n'
  objects.forEach((value, i) => {
    xref += String(pdf.length).padStart(10, '0') + ' 00000 n \n'
    pdf += i + 1 + ' 0 obj\n' + value + '\nendobj\n'
  })
  return new Blob(
    [pdf + xref + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n'],
    { type: 'application/pdf' },
  )
}

export function translateSample(project: Project, lang: Language): Project {
  return {
    ...project,
    entries: entries(lang),
    recipe: template('catalog', lang),
    title: lang === 'en' ? 'Studio collection' : '家居新品系列',
  }
}

export async function sampleProject(lang: Language): Promise<Project> {
  const sources: Source[] = []
  const list = entries(lang)
  for (const [i, { id }] of list.entries()) {
    const add = (path: string, blob: Blob) => sources.push({ path, blob })
    const label = products[i][0]
    add(
      'Photos/' + id + '_cover' + (i === 0 ? '_01' : '') + '.jpg',
      await picture(i, 'cover', i === 4 ? 320 : 1000),
    )
    if (i === 0) add('Photos/' + id + '_cover_02.jpg', await picture(i, 'alternate', 1000))
    if (i === 4) add('Inbox/Pebble clock large.jpg', await picture(i, 'cover', 1000))
    add(
      i === 7 ? 'Inbox/Dune mug closeup.jpg' : 'Photos/' + id + '_detail.jpg',
      await picture(i, 'detail', 640),
    )
    add(i === 2 ? 'Inbox/Arc kettle.pdf' : 'Sheets/' + id + '_spec.pdf', sheet(id, label))
    if (i === 9) add('Sheets/' + id + '_spec_v2.pdf', sheet(id, label, 2))
  }
  return translateSample(
    {
      title: '',
      batchId: crypto.randomUUID(),
      entries: list,
      recipe: template('catalog', lang),
      decisions: [],
      files: await scan(sources),
    },
    lang,
  )
}

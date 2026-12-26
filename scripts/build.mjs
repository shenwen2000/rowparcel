import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const root = fileURLToPath(new URL('..', import.meta.url))
const file = (name) => readFile(resolve(root, name), 'utf8')
const packages = [
  'fflate',
  'saxes',
  'xmlchars',
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/plus-jakarta-sans',
]
async function licenses(deps) {
  const notices = [await file('LICENSE')]
  for (const name of deps) {
    const dir = 'node_modules/' + name
    const { version } = JSON.parse(await file(dir + '/package.json'))
    notices.push(
      name +
        ' ' +
        version +
        '\n\n' +
        (await file(name === 'saxes' ? 'scripts/licenses/saxes.txt' : dir + '/LICENSE')),
    )
  }
  return notices.join('\n---\n\n').replaceAll('\r\n', '\n')
}

const settings = {
  absWorkingDir: root,
  bundle: true,
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'warning',
  write: false,
}
export async function cliBuild() {
  const notices = await licenses(packages.slice(0, 3))
  const { outputFiles } = await build({
    ...settings,
    entryPoints: ['src/cli/main.ts'],
    platform: 'node',
    format: 'esm',
    target: 'node24',
    banner: { js: '#!/usr/bin/env node' },
    footer: { js: '/*\n' + notices.replaceAll('*/', '* /') + '\n*/' },
  })
  await writeFile(resolve(root, 'dist/rowparcel.mjs'), outputFiles[0].contents, { mode: 0o755 })
}

async function supplierTemplate() {
  const built = await build({
    ...settings,
    entryPoints: ['src/return-page/index.ts'],
    outfile: 'dist/reply.js',
    platform: 'browser',
    format: 'iife',
    minify: true,
    target: ['chrome110', 'firefox118', 'safari17'],
  })
  const asset = (ext) => built.outputFiles.find((f) => f.path.endsWith(ext)).text
  const js = asset('.js').replaceAll('\r\n', '\n')
  const hash = createHash('sha256').update(js).digest('base64')
  const notices = (await licenses(['fflate'])).replace(/<\/script/gi, '<\\/script')
  const icon = encodeURIComponent(await file('src/app/mark.svg'))
  return `<!doctype html>
<html lang="%%LANG%%">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src blob: data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>RowParcel · File request · 补件单</title>
<link rel="icon" href="data:image/svg+xml,${icon}">
<style>${asset('.css')}</style>
</head>
<body><div id="root"></div><noscript>Open in a browser with JavaScript enabled. 请用支持 JavaScript 的浏览器打开。</noscript>
<script type="text/plain" id="notices">${notices}</script>
<script type="application/json" id="request">%%REQUEST%%</script>
<script>${js}</script></body></html>\n`
}

export async function webBuild() {
  const built = await build({
    ...settings,
    entryPoints: ['src/app/index.tsx'],
    outfile: 'dist/app.js',
    platform: 'browser',
    loader: { '.woff2': 'dataurl', '.svg': 'dataurl' },
    format: 'iife',
    minify: true,
    target: ['chrome110', 'firefox118', 'safari17'],
    define: {
      'process.env.NODE_ENV': '"production"',
      __REQUEST_TEMPLATE__: JSON.stringify(await supplierTemplate()),
    },
  })
  const asset = (ext) => built.outputFiles.find((f) => f.path.endsWith(ext)).text
  const js = asset('.js').replaceAll('\r\n', '\n')
  const css = asset('.css')
  const hash = createHash('sha256').update(js).digest('base64')
  const notices = (await licenses(packages)).replace(/<\/script/gi, '<\\/script')
  const icon = encodeURIComponent(await file('src/app/mark.svg'))
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; font-src data:; img-src blob: data:; worker-src blob:; base-uri 'none'; form-action 'none'">
<meta name="theme-color" content="#f7f8f6">
<meta name="description" content="Match files to a spreadsheet, check what’s missing and export ready rows in one ZIP. Works offline.">
<link rel="icon" href="data:image/svg+xml,${icon}">
<title>RowParcel · 齐件</title>
<style>${css}</style>
</head>
<body><div id="root"></div><noscript>RowParcel requires JavaScript. 请启用 JavaScript 以使用齐件。</noscript>
<script type="text/plain" id="notices">${notices}</script>
<script>${js}</script></body></html>\n`
  await writeFile(resolve(root, 'dist/RowParcel.html'), html)
}

export async function buildAll() {
  await mkdir(resolve(root, 'dist'), { recursive: true })
  await Promise.all([webBuild(), cliBuild()])
  const lines = []
  for (const path of ['RowParcel.html', 'rowparcel.mjs']) {
    const bytes = await readFile(resolve(root, 'dist', path))
    lines.push(createHash('sha256').update(bytes).digest('hex') + '  ' + path)
    console.log(path + '  ' + Math.ceil(bytes.length / 1024) + ' KiB')
  }
  await writeFile(resolve(root, 'dist/SHA256SUMS'), lines.join('\n') + '\n')
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--cli')) {
    await mkdir(resolve(root, 'dist'), { recursive: true })
    await cliBuild()
  } else await buildAll()
}

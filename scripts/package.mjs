// Bundle an explicit allowlist so a release never picks up the developer's files.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { zipSync, unzipSync, strToU8 } from 'fflate'
import { templateNames, template } from '../src/templates.ts'

const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const name = 'RowParcel-' + version + '.zip'
assert.equal(
  execFileSync(process.execPath, ['dist/rowparcel.mjs', '--version'], { encoding: 'utf8' }).trim(),
  version,
)
const files = Object.create(null)
const read = (path) => readFile(path)
for (const path of ['RowParcel.html', 'rowparcel.mjs']) files[path] = await read('dist/' + path)
for (const path of [
  'LICENSE',
  'CHANGELOG.md',
  'docs/requests.md',
  'START-HERE.md',
  'examples/studio.csv',
  'examples/course.csv',
  'examples/one-per-id.json',
  'docs/cli.md',
  'docs/rules.md',
  'README.md',
  'README.zh-CN.md',
  'docs/checklist.png',
  'docs/checklist.zh-CN.png',
  'docs/roadmap.md',
  'CONTRIBUTING.md',
  'scripts/licenses/saxes.txt',
])
  files[path] = await read(path)
for (const lang of ['en', 'zh']) {
  for (const key of templateNames) {
    files['rules/' + key + '.' + lang + '.json'] = strToU8(
      JSON.stringify(template(key, lang), null, 2) + '\n',
    )
  }
}
const packed = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) })
const actual = unzipSync(packed)
assert.deepEqual(Object.keys(actual).sort(), Object.keys(files).sort())
for (const [path, original] of Object.entries(files))
  assert.ok(Buffer.from(actual[path]).equals(original), path)
await writeFile('dist/' + name, packed)
const sums = ['RowParcel.html', 'rowparcel.mjs', name].map((path) => {
  const value = path === name ? packed : files[path]
  return createHash('sha256').update(value).digest('hex') + '  ' + path
})
await writeFile('dist/SHA256SUMS', sums.join('\n') + '\n')
console.log(
  'Checked ' +
    Object.keys(files).length +
    ' files · dist/' +
    name +
    ' · ' +
    Math.ceil(packed.length / 1024) +
    ' KiB',
)

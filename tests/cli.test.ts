import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { join, resolve, dirname, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const cli = fileURLToPath(new URL('../src/cli/main.ts', import.meta.url))
function fixture(t: TestContext) {
  const temp = resolve(tmpdir())
  const dir = mkdtempSync(join(temp, 'rowparcel-test-'))
  t.after(() => {
    assert.equal(dirname(dir), temp)
    assert.match(basename(dir), /^rowparcel-test-[a-z\d]+$/i)
    rmSync(dir, { recursive: true, force: true })
  })
  const path = (file: string) => join(dir, file)
  const read = (file: string) => readFileSync(path(file), 'utf8')
  function exec(expected: number, ...args: string[]) {
    const proc = spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 30000,
    })
    assert.equal(proc.error, undefined)
    assert.equal(proc.status, expected, proc.stderr + '\n' + proc.stdout)
    return expected === 2 ? proc.stderr : proc.stdout
  }
  return { path, read, exec }
}

test('CLI example reports pending rows, exports only complete files and replays the snapshot', (t) => {
  const { path, exec, read } = fixture(t)
  exec(0, 'init', 'work')
  const base = [
    'check',
    '--list',
    'work/roster.csv',
    '--files',
    'work/files',
    '--recipe',
    'work/rules.json',
  ]
  const filesBefore = readdirSync(path('work/files'))
  const text = exec(1, ...base, '--json', '--out', 'first', '--pack', '--copy', '--lang', 'zh')
  const summary = JSON.parse(text)
  assert.deepEqual(
    [summary.ready, summary.review, summary.missing, summary.invalid, summary.unmatched],
    [2, 1, 1, 0, 1],
  )
  assert.deepEqual(readdirSync(path('work/files')), filesBefore)
  assert.match(read('first/issues.csv'), /缺件/)
  assert.match(read('first/requests.txt'), /你好/)
  assert.deepEqual(JSON.parse(read('first/summary.json')), summary)
  const packed = unzipSync(readFileSync(path('first/ready.zip')))
  assert.deepEqual(Object.keys(packed), ['A1/A1_Bio_01.txt', '0004/0004_Bio_01.txt'])
  for (const [name, bytes] of Object.entries(packed)) {
    assert.equal(read('first/ready/' + name), strFromU8(bytes))
  }
  assert.equal(read('work/files/A1.txt'), read('first/ready/A1/A1_Bio_01.txt'))
  const followup = [
    'check',
    '--project',
    'first/project.rowparcel.json',
    '--files',
    'work/files',
    '--json',
  ]
  assert.deepEqual(JSON.parse(exec(1, ...followup)).changes, {
    added: 0,
    removed: 0,
    regressed: [],
    resolved: [],
  })
  writeFileSync(path('work/files/0003.txt'), 'New bio')
  assert.deepEqual(JSON.parse(exec(1, ...followup)).changes, {
    added: 1,
    removed: 0,
    regressed: [],
    resolved: ['0003'],
  })
  assert.match(exec(2, ...base, '--out', 'first'), /already exists/)
  assert.deepEqual(JSON.parse(read('first/summary.json')), summary)
  assert.match(exec(2, ...base, '--out', 'work/files/exports'), /outside the input/)
  assert.match(exec(2, 'init', 'work'), /already exists/)
})

test('CLI understands custom headers, strict unmatched policy and archive inputs', (t) => {
  const { path, exec } = fixture(t)
  writeFileSync(path('list.tsv'), 'label\tref\tvendor\ttags\nKettle\t002\tNan\t壶|Water\n')
  writeFileSync(
    path('batch.zip'),
    zipSync({ 'source/壶.md': strToU8('text'), 'other.txt': strToU8('unmatched') }),
  )
  const cmd = [
    'check',
    '--list',
    'list.tsv',
    '--files',
    'batch.zip',
    '--id',
    'ref',
    '--name',
    'label',
    '--owner',
    'vendor',
    '--aliases',
    'tags',
    '--json',
  ]
  const report = JSON.parse(exec(0, ...cmd))
  assert.equal(report.rows, 1)
  assert.equal(report.ready, 1)
  assert.equal(report.unmatched, 1)
  assert.deepEqual(JSON.parse(exec(1, ...cmd, '--strict')), report)
  assert.equal(readdirSync(path('.')).length, 2)
  assert.match(exec(2, ...cmd, '--pack'), /require --out/)
  assert.match(exec(2, ...cmd, '--id', 'no such header'), /Missing or ambiguous/)
  assert.match(exec(2, ...cmd, '--template', 'bogus'), /Unknown template/)
})

test('CLI fails on invalid configuration and never creates a misleading empty delivery', (t) => {
  const { path, exec, read } = fixture(t)
  mkdirSync(path('source'))
  writeFileSync(path('source/list.csv'), 'ID,Name\n0007,chair\n')
  writeFileSync(path('source/rules.json'), '{}')
  const base = ['check', '--list', 'source/list.csv', '--files', 'source']
  assert.match(exec(2, ...base, '--recipe', 'source/rules.json', '--out', 'bad'), /version/)
  assert.deepEqual(readdirSync(path('.')), ['source'])
  writeFileSync(path('source/.secret'), 'not a source')
  exec(1, ...base, '--out', 'empty', '--pack', '--copy')
  assert.equal(JSON.parse(read('empty/summary.json')).files, 1)
  assert.ok(!readdirSync(path('empty')).some((name) => name.startsWith('ready')))
  assert.match(exec(2, 'check', '--project', 'empty/project.rowparcel.json'), /Reattach/)
  assert.match(exec(2, ...base, '--lang', 'fr'), /--lang/)
})

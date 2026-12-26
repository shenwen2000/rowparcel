import { performance } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { audit } from '../src/engine/index.ts'
import { template } from '../src/templates.ts'
const size = Number(process.argv[2] ?? 10000)
if (!Number.isSafeInteger(size) || size < 1 || size > 100000)
  throw new Error('Use 1 to 100,000 rows.')
const rows = Array.from({ length: size }, (_, i) => ({
  id: 'P-' + String(i + 1).padStart(6, '0'),
  name: 'Item ' + (i + 1),
  owner: '',
  aliases: [],
}))
const files = rows.flatMap((r) =>
  ['cover.jpg', 'detail.png', 'spec.pdf'].map((suffix) => ({
    id: r.id + '_' + suffix,
    path: 'Catalog/' + r.id + '/' + suffix,
    width: 1000,
    height: 1000,
    size: 1024,
  })),
)
const rules = template('catalog', 'en').rules
const runs = []
for (let i = 0; i < 5; i++) {
  const start = performance.now()
  const result = audit(rows, rules, files)
  const ms = performance.now() - start
  assert.equal(result.counts.ready, size)
  assert.equal(result.matches.length, files.length)
  assert.ok(
    result.matches.every(
      (m, n) => m.source === 'auto' && m.targets[0].entryId === rows[Math.floor(n / 3)].id,
    ),
  )
  runs.push(Math.round(ms))
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      rows: size,
      files: files.length,
      input: 'synthetic metadata only, no file I/O',
      milliseconds: runs,
      median: runs.toSorted((a, b) => a - b)[2],
    },
    null,
    2,
  ),
)

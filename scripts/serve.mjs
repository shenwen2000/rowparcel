import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { watch } from 'node:fs'
import { buildAll, webBuild } from './build.mjs'

const portArg = process.argv.indexOf('--port')
const port = Number(portArg > 0 ? process.argv[portArg + 1] : 4183)
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error('Choose a port between 1 and 65535.')
await buildAll()
if (process.argv.includes('--watch')) {
  let debounce
  watch(new URL('../src', import.meta.url), { recursive: true }, () => {
    clearTimeout(debounce)
    debounce = setTimeout(
      () =>
        webBuild()
          .then(() => console.log('Rebuilt. Reload the page.'))
          .catch(console.error),
      120,
    )
  })
}
const server = createServer(async (req, res) => {
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    !['/', '/RowParcel.html'].includes(req.url.split('?')[0])
  ) {
    res.writeHead(404).end()
    return
  }
  try {
    const html = await readFile(new URL('../dist/RowParcel.html', import.meta.url))
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
    })
    res.end(req.method === 'HEAD' ? undefined : html)
  } catch {
    res.writeHead(503).end('Build pending')
  }
})
server.listen(port, '127.0.0.1', () => console.log('RowParcel → http://127.0.0.1:' + port))

import { openAsBlob } from 'node:fs'
import { lstat, opendir, readFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { fileLimit, unpack, visiblePath, type Source } from '../io/files.ts'

export async function boundedFile(path: string, max: number) {
  const stats = await lstat(path)
  if (!stats.isFile() || stats.size > max)
    throw new Error('Expected a regular file up to ' + max / 1048576 + ' MiB — ' + path)
  const bytes = await readFile(path)
  if (bytes.length > max) throw new Error('File grew while reading — ' + path)
  return bytes
}

export async function discover(root: string, exclude: string[] = []): Promise<Source[]> {
  const target = resolve(root)
  const stats = await lstat(target)
  if (stats.isFile() && basename(root).toLowerCase().endsWith('.zip'))
    return unpack(await openAsBlob(target))
  if (!stats.isDirectory()) throw new Error('Select a directory or ZIP file. Symlinks are skipped.')
  const skip = new Set(exclude.map((f) => resolve(f)))
  const found: Source[] = []
  async function walk(dir: string, prefix: string, depth: number) {
    if (depth > 128) throw new Error('Input folder is nested too deeply.')
    for await (const child of await opendir(dir)) {
      if (!visiblePath(child.name) || child.isSymbolicLink()) continue
      const path = join(dir, child.name)
      if (skip.has(path)) continue
      const relative = prefix + child.name
      if (child.isDirectory()) await walk(path, relative + '/', depth + 1)
      else if (child.isFile()) {
        if (found.length >= fileLimit) throw new Error('Input exceeds 50,000 files.')
        found.push({ path: relative, blob: await openAsBlob(path) })
      }
    }
  }
  await walk(target, '', 0)
  return found
}

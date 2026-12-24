// Keeps on disk what takes long to compute and comes out the same every time. The key hashes the
// source of everything that computes it, so a stale file is never read.
import { createHash } from 'node:crypto'
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { deserialize, serialize } from 'node:v8'

/** Files kept per tag, so switching between a few versions of the code stays warm. */
const KEPT = 3

export const cacheKey = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16)

/** The text of `entry` and of every file it imports by a relative path, directly or not. */
export function sources(entry: string): string[] {
  const texts = new Map<string, string>()
  const visit = (path: string) => {
    if (texts.has(path)) return
    const text = readFileSync(path, 'utf8')
    texts.set(path, text)
    for (const [, to] of text.matchAll(/(?:from |import\(|import )'(\.{1,2}\/[^']+)'/g)) {
      const target = join(path, '..', to!)
      visit(existsSync(target) ? target : `${target}.ts`)
    }
  }
  visit(entry)
  return [...texts.values()]
}

/** One read or write call takes at most 2 GiB, and the rows with switches are larger. */
const CHUNK = 2 ** 30

function readWhole(file: string) {
  const data = Buffer.allocUnsafe(statSync(file).size)
  const fd = openSync(file, 'r')
  for (let at = 0; at < data.length;) at += readSync(fd, data, at, Math.min(CHUNK, data.length - at), at)
  closeSync(fd)
  return data
}

function writeWhole(file: string, data: Buffer) {
  const fd = openSync(file, 'w')
  for (let at = 0; at < data.length;) at += writeSync(fd, data, at, Math.min(CHUNK, data.length - at))
  closeSync(fd)
}

/** The value saved under `tag` and `key`, else the one `compute` gives, saved for next time. */
export async function cached<T>(dir: string, tag: string, key: string, compute: () => Promise<T>, fresh = false) {
  const file = join(dir, `${tag}-${key}.bin`)
  if (!fresh && existsSync(file)) {
    try {
      return { value: deserialize(readWhole(file)) as T, hit: true }
    }
    catch { /* unreadable, or pruned meanwhile by another run: compute it again */ }
  }
  const value = await compute()
  const temp = `${file}.${process.pid}.tmp`
  writeWhole(temp, serialize(value))
  renameSync(temp, file)
  const own = new RegExp(`^${tag}-[0-9a-f]{16}\\.bin$`)
  const old = readdirSync(dir).filter(name => own.test(name)).map(name => join(dir, name))
    .map(path => [path, statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? 0] as const)
    .sort((a, b) => b[1] - a[1]).slice(KEPT)
  for (const [path] of old) rmSync(path, { force: true })
  return { value, hit: false }
}

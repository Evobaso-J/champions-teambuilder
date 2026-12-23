// Caches public Pokémon Showdown replays in .replays/, so each log is downloaded only once.
// Usage: pnpm replays [pagesPerFormat=40] [--bo3]   (--bo3: best-of-three only, what training reads)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BO3, SINGLE } from './regulation.mjs'

export const FORMATS = [SINGLE, BO3]
const API = 'https://replay.pokemonshowdown.com'
const CACHE = new URL('../.replays/', import.meta.url)

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function get(url, json) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url)
      if (res.ok) return json ? await res.json() : await res.text()
      if (res.status === 404) return null
    }
    catch { /* retry */ }
    await sleep(1000 * (attempt + 1))
  }
  return null
}

async function listReplays(format, pages) {
  const found = []
  let before
  for (let page = 0; page < pages; page++) {
    const rows = await get(`${API}/search.json?format=${format}${before ? `&before=${before}` : ''}`, true)
    if (!rows?.length) break
    found.push(...rows.slice(0, 50))
    if (rows.length < 51) break
    before = rows[49].uploadtime
  }
  return found
}

const logFile = (format, id) => new URL(`${format}/${id}.log`, CACHE)
function readIndex(format) {
  const file = new URL(`${format}/index.json`, CACHE)
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
}

/** Lists the latest replays of `formats` and saves the logs that are not on disk yet. */
export async function download(pages = 40, formats = FORMATS) {
  const listed = await Promise.all(formats.map(f => listReplays(f, pages)))
  const queue = []
  for (const [i, format] of formats.entries()) {
    mkdirSync(new URL(`${format}/`, CACHE), { recursive: true })
    const index = new Map(readIndex(format).map(r => [r.id, r]))
    for (const { id, rating, players, uploadtime } of listed[i]) {
      index.set(id, { id, rating, players, uploadtime })
      if (!existsSync(logFile(format, id))) queue.push([format, id])
    }
    writeFileSync(new URL(`${format}/index.json`, CACHE), JSON.stringify([...index.values()]) + '\n')
  }
  console.log(`${listed.flat().length} replays listed, ${queue.length} to download`)
  let saved = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let next = queue.pop(); next; next = queue.pop()) {
      const [format, id] = next
      const log = await get(`${API}/${id}.log`)
      if (!log) continue
      writeFileSync(logFile(format, id), log)
      if (++saved % 500 === 0) console.log(`${saved} logs saved so far`)
    }
  }))
  console.log(`${saved} logs saved`)
}

/** Every cached replay of `format`. */
export function readReplays(format) {
  return readIndex(format)
    .filter(r => existsSync(logFile(format, r.id)))
    .map(({ id, rating, players, uploadtime }) => ({ id, rating, players, uploadtime, log: readFileSync(logFile(format, id), 'utf8').split('\n') }))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const pages = args.find(a => a !== '--bo3')
  await download(Number(pages ?? 40), args.includes('--bo3') ? [BO3] : FORMATS)
}

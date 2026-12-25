// Caches the tournaments of the current regulation from Limitless in .replays/tournaments.json:
// every entrant's team sheet and record, and who beat whom. `pnpm validate --tournaments` reads it.
// Usage: pnpm tournaments
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { LIMITLESS } from './regulation.mjs'

const API = 'https://play.limitlesstcg.com/api'
const FILE = new URL('../.replays/tournaments.json', import.meta.url)

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function get(path) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(`${API}${path}`)
      if (res.ok) return await res.json()
      if (res.status === 404) return null
    }
    catch { /* retry */ }
    await sleep(2000 * (attempt + 1))
  }
  return null
}

const saved = new Map((existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : []).map(t => [t.id, t]))
const listed = []
for (let page = 1; ; page++) {
  const rows = await get(`/tournaments?game=VGC&format=${LIMITLESS}&limit=500&page=${page}`)
  if (!rows?.length) break
  listed.push(...rows)
  if (rows.length < 500) break
}
let fetched = 0
for (const { id, name, date, players } of listed) {
  // A finished tournament does not change: one already on disk is kept.
  if (saved.has(id)) continue
  const [standings, pairings] = [await get(`/tournaments/${id}/standings`), await get(`/tournaments/${id}/pairings`)]
  await sleep(300)
  if (!standings || !pairings) continue
  saved.set(id, {
    id, name, date, players,
    standings: standings.map(s => ({ player: s.player, placing: s.placing, record: s.record, drop: s.drop, decklist: s.decklist })),
    pairings: pairings.map(p => ({ round: p.round, phase: p.phase, player1: p.player1, player2: p.player2, winner: p.winner })),
  })
  fetched++
}
mkdirSync(new URL('../.replays/', import.meta.url), { recursive: true })
const all = [...saved.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
writeFileSync(FILE, JSON.stringify(all) + '\n')
const sheets = all.reduce((n, t) => n + t.standings.filter(s => s.decklist?.length).length, 0)
const matches = all.reduce((n, t) => n + t.pairings.filter(p => p.player2 && typeof p.winner === 'string').length, 0)
console.log(`${listed.length} tournaments listed, ${fetched} fetched: ${all.length} on disk, ${sheets} team sheets, ${matches} matches with a winner`)

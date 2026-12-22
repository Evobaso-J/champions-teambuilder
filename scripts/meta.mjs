// Builds shared/meta.json and shared/teams.json from public Pokémon Showdown replays.
// Usage: node scripts/meta.mjs [pagesPerFormat=20]
// Usage counts come from team preview of both formats; sets come only from the
// Bo3 format, where Open Team Sheets are forced and logs carry `|showteam|`.
// teams.json holds the most common full teams, the opponents of simulated games.
import { writeFileSync } from 'node:fs'
import calc from '@smogon/calc'

const FORMATS = ['gen9championsvgc2026regmd', 'gen9championsvgc2026regmdbo3']
const PAGES = Number(process.argv[2] ?? 20)
const TOP = 40
const TOP_TEAMS = 20
const API = 'https://replay.pokemonshowdown.com'
const gen = calc.Generations.get(0)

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

async function listReplays(format) {
  const ids = []
  let before
  for (let page = 0; page < PAGES; page++) {
    const rows = await get(`${API}/search.json?format=${format}${before ? `&before=${before}` : ''}`, true)
    if (!rows?.length) break
    ids.push(...rows.slice(0, 50).map(r => r.id))
    if (rows.length < 51) break
    before = rows[49].uploadtime
  }
  return ids
}

/** The name the calc knows, or null when Champions does not have it. */
const named = (kind, raw) => gen[kind].get(calc.toID(raw))?.name ?? null

const count = (map, key) => key && map.set(key, (map.get(key) ?? 0) + 1)
const top = (map, total, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n)
  .map(([name, c]) => ({ name, pct: Math.round(100 * c / total) }))

/**
 * Team sheets never show stat points, so every sheet gets the textbook spread for its nature:
 * 32 in the attacking stat, then 32 in Speed (fast natures), a defence (defensive natures) or HP.
 */
function guessSp(nature, moves) {
  const { plus, minus } = gen.natures.get(calc.toID(nature)) ?? {}
  const physical = moves.filter(m => gen.moves.get(calc.toID(m))?.category === 'Physical').length
  const special = moves.filter(m => gen.moves.get(calc.toID(m))?.category === 'Special').length
  const attack = plus === 'atk' || plus === 'spa' ? plus : minus === 'atk' ? 'spa' : minus === 'spa' ? 'atk' : physical >= special ? 'atk' : 'spa'
  const sp = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
  if (plus === 'def' || plus === 'spd') Object.assign(sp, { hp: 32, [plus]: 32, [attack]: 2 })
  else if (plus === 'spe') Object.assign(sp, { [attack]: 32, spe: 32, hp: 2 })
  else Object.assign(sp, { [attack]: 32, hp: 32, [minus === 'spe' ? 'def' : 'spe']: 2 })
  return sp
}

const usage = new Map()
const sets = new Map()
const sheets = new Map()
let teams = 0
let games = 0
let newest = 0

function readLog(log) {
  games++
  const time = Number(/^\|t:\|(\d+)/m.exec(log)?.[1] ?? 0)
  if (time > newest) newest = time
  const seen = { p1: new Set(), p2: new Set() }
  for (const [, side, details] of log.matchAll(/^\|poke\|(p[12])\|([^|]+)/gm)) {
    // "Urshifu-*" style wildcards and gender/level suffixes are not part of the name.
    const name = named('species', details.split(',')[0].replace(/-\*$/, ''))
    if (name) seen[side].add(name)
  }
  for (const side of [seen.p1, seen.p2]) {
    if (!side.size) continue
    teams++
    for (const name of side) count(usage, name)
  }
  const players = Object.fromEntries([...log.matchAll(/^\|player\|(p[12])\|([^|]+)/gm)].map(m => [m[1], m[2]]))
  const winner = /^\|win\|(.+)$/m.exec(log)?.[1]
  for (const [, seat, packed] of log.matchAll(/^\|showteam\|(p[12])\|(.+)$/gm)) {
    const members = []
    for (const mon of packed.split(']')) {
      const [nick, species, item, ability, moves, nature] = mon.split('|')
      const name = named('species', species || nick)
      if (!name) continue
      if (!sets.has(name)) {
        sets.set(name, { n: 0, items: new Map(), abilities: new Map(), natures: new Map(), moves: new Map() })
      }
      const s = sets.get(name)
      s.n++
      count(s.items, named('items', item))
      count(s.abilities, named('abilities', ability))
      count(s.natures, nature)
      for (const move of moves.split(',')) count(s.moves, named('moves', move))
      const known = moves.split(',').map(m => named('moves', m)).filter(Boolean)
      members.push({
        species: name, item: named('items', item) ?? '', ability: named('abilities', ability) ?? '',
        nature: nature || 'Hardy', moves: known, sp: guessSp(nature, known),
      })
    }
    if (members.length !== 6) continue
    // One entry per set of six species; the sheet kept is the latest one seen.
    const key = members.map(m => m.species).sort().join('|')
    const entry = sheets.get(key) ?? { games: 0, wins: 0, members }
    entry.games++
    if (winner && players[seat] === winner) entry.wins++
    sheets.set(key, { ...entry, members })
  }
}

const ids = (await Promise.all(FORMATS.map(listReplays))).flat()
console.log(`${ids.length} replays listed`)
const queue = [...ids]
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let id = queue.pop(); id; id = queue.pop()) {
    const log = await get(`${API}/${id}.log`)
    if (log) readLog(log)
  }
}))

const pokemon = top(usage, teams, TOP).map(({ name, pct }) => {
  const s = sets.get(name)
  return {
    name,
    usage: pct,
    sheets: s?.n ?? 0,
    items: s ? top(s.items, s.n, 3) : [],
    abilities: s ? top(s.abilities, s.n, 2) : [],
    natures: s ? top(s.natures, s.n, 2) : [],
    moves: s ? top(s.moves, s.n, 8) : [],
  }
})

const meta = {
  format: '[Gen 9 Champions] VGC 2026 Reg M-D',
  source: 'replay.pokemonshowdown.com',
  updated: new Date(newest * 1000).toISOString().slice(0, 10),
  games,
  teams,
  pokemon,
}
writeFileSync(new URL('../shared/meta.json', import.meta.url), JSON.stringify(meta, null, 1) + '\n')

const topTeams = [...sheets.values()].sort((a, b) => b.games - a.games).slice(0, TOP_TEAMS)
writeFileSync(new URL('../shared/teams.json', import.meta.url), JSON.stringify(topTeams) + '\n')
console.log(`${sheets.size} distinct teams with sheets, kept ${topTeams.length}: ${topTeams.map(t => t.games).join(' ')}`)
console.log(`${games} games, ${teams} teams, top: ${pokemon.slice(0, 8).map(p => `${p.name} ${p.usage}%`).join(', ')}`)

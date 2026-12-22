// Builds shared/playbook.json: how real players use each Pokémon, measured on public
// Pokémon Showdown replays. The simulation bot plays by these habits.
// Usage: pnpm playbook [pagesPerFormat=40]
import { writeFileSync } from 'node:fs'
import { addLog, rates } from './replay-stats.mjs'

const FORMATS = ['gen9championsvgc2026regmd', 'gen9championsvgc2026regmdbo3']
const PAGES = Number(process.argv[2] ?? 40)
const API = 'https://replay.pokemonshowdown.com'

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

const stats = new Map()
let games = 0
const queue = (await Promise.all(FORMATS.map(listReplays))).flat()
console.log(`${queue.length} replays listed`)
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let id = queue.pop(); id; id = queue.pop()) {
    const log = await get(`${API}/${id}.log`)
    if (!log) continue
    addLog(stats, log.split('\n'))
    games++
  }
}))

const playbook = { games, ...rates(stats) }
writeFileSync(new URL('../shared/playbook.json', import.meta.url), JSON.stringify(playbook) + '\n')
console.log(`${games} games, ${Object.keys(playbook.species).length} Pokémon, ${Object.keys(playbook.moves).length} moves, switch rate ${playbook.switch}`)
for (const name of ['Farigiraf', 'Incineroar', 'Whimsicott', 'Sneasler', 'Indeedee-F']) console.log(name, JSON.stringify(playbook.species[name]))
console.log('moves', JSON.stringify(Object.fromEntries(['Protect', 'Trick Room', 'Tailwind', 'Fake Out', 'Follow Me', 'Parting Shot', 'Helping Hand', 'Spore', 'Taunt'].map(m => [m, playbook.moves[m]]))))

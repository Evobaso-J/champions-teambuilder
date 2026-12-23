// Writes .replays/spreads.json: Pikalytics' nature and stat points for the species of the Bo3 team
// sheets that shared/meta.json does not cover, for pnpm validate. Usage: pnpm spreads
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { meta } from '../shared/dex'
import { parseSpread, readSheet } from '../shared/sheets'
import { readReplays } from './replays.mjs'

const SITE = 'https://www.pikalytics.com/ai/pokedex/gen9championsvgc2026regmd'
const file = new URL('../.replays/spreads.json', import.meta.url)
const sleep = ms => new Promise(r => setTimeout(r, ms))

const covered = new Set(meta.pokemon.map(p => p.name))
const needed = new Set()
for (const { log } of readReplays('gen9championsvgc2026regmdbo3')) {
  for (const line of log.filter(l => l.startsWith('|showteam|'))) {
    for (const { species } of readSheet(line.split('|').slice(3).join('|')).team) {
      if (!covered.has(species)) needed.add(species)
    }
  }
}

const spreads = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const missing = [...needed].filter(name => !spreads[name]).sort()
let ladder = 0
let faq = 0
let noNature = 0
const leftOut = []
for (const name of missing) {
  await sleep(300) // one request at a time, a few per second: this is someone else's server
  const res = await fetch(`${SITE}/${encodeURIComponent(name)}`, { headers: { 'user-agent': 'champions-teambuilder data refresh' } })
  if (!res.ok && res.status !== 404) throw new Error(`${name}: HTTP ${res.status}`)
  const spread = res.ok ? parseSpread(await res.text()) : null
  if (!spread) {
    leftOut.push(name)
    continue
  }
  if (spread.ladder) ladder++
  else faq++
  if (!spread.nature) noNature++
  spreads[name] = { nature: spread.nature, sp: spread.sp }
  // Saved as it goes, so a failed run does not ask for the same pages again.
  writeFileSync(file, JSON.stringify(spreads) + '\n')
}

console.log(`${needed.size} species needed, ${needed.size - missing.length} already in the file, ${missing.length} fetched`)
console.log(`from the ladder line: ${ladder}; from the FAQ line: ${faq}, ${noNature} of them without a nature`)
console.log(`left out (${leftOut.length}): ${leftOut.join(', ') || 'none'}`)

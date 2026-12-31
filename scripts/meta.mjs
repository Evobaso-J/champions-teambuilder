// Builds shared/meta.json and shared/teams.json from Pikalytics' pages for AI agents
// (https://www.pikalytics.com/ai, Markdown). Usage: pnpm meta
// meta.json: usage, win rate, common moves, items, abilities and the top ladder spread of the
// most used Pokémon. teams.json: the ten best tournament teams, the field of simulated games.
// spreads.json: the top ladder nature and stat points of every other Pokémon, for the speed screen.
import { readFileSync, writeFileSync } from 'node:fs'
import calc from '@smogon/calc'
import { NAME, PIKALYTICS, SINGLE } from './regulation.mjs'

const SITE = 'https://www.pikalytics.com/ai'
const TOP = 40
const TOP_TEAMS = 10
const gen = calc.Generations.get(0)

const sleep = ms => new Promise(r => setTimeout(r, ms))
async function page(path) {
  await sleep(300) // one request at a time, a few per second: this is someone else's server
  const res = await fetch(`${SITE}/${path}`, { headers: { 'user-agent': 'champions-teambuilder data refresh' } })
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`)
  return res.text()
}

/** The name the calc knows, or null when Champions does not have it. */
const named = (kind, raw) => gen[kind].get(calc.toID(raw))?.name ?? null
/** "Garchomp-Mega-Z" in a team list is a Garchomp holding its stone. */
const baseName = raw => named('species', raw.trim().replace(/-Mega(-[XYZ])?$/, ''))

/** Rows of the first Markdown table under `heading`, as arrays of cell text. Escaped pipes stay in their cell. */
function table(markdown, heading) {
  const start = markdown.indexOf(heading)
  if (start < 0) throw new Error(`Pikalytics changed its layout: no "${heading}"`)
  return markdown.slice(start).split('\n').slice(1)
    .filter((line, i, all) => line.startsWith('|') && all.slice(0, i).every(l => !l.startsWith('## ')))
    .slice(2)
    .map(line => line.replaceAll('\\|', '\u0000').split('|').slice(1, -1).map(c => c.replaceAll('\u0000', '|').trim()))
}

/** "- **Close Combat**: 99.677%" lines under a heading. */
function shares(markdown, heading, kind, max) {
  const section = markdown.split(`## ${heading}\n`)[1]?.split('\n## ')[0] ?? ''
  return [...section.matchAll(/^- \*\*(.+?)\*\*: ([\d.]+)%/gm)]
    .map(([, name, pct]) => ({ name: named(kind, name), pct: Math.round(Number(pct)) }))
    .filter(s => s.name)
    .slice(0, max)
}

const STATS = { HP: 'hp', Atk: 'atk', Def: 'def', SpA: 'spa', SpD: 'spd', Spe: 'spe' }
const cache = new Map()
/** Everything one Pokémon's page says. */
async function pokemon(name) {
  if (cache.has(name)) return cache.get(name)
  const md = await page(`pokedex/${SINGLE}/${encodeURIComponent(name)}`)
  // "**Top on ladder**: Adamant nature (71.6%), 2 HP / 32 Atk / 32 Spe SP spread (37.5%), from in-game ranked data"
  const ladder = /\*\*Top on ladder\*\*: (\w+) nature \(([\d.]+)%\), (.+?) SP spread \(([\d.]+)%\)/.exec(md)
  const spread = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
  for (const part of ladder?.[3].split('/') ?? []) {
    const [value, label] = part.trim().split(' ')
    if (STATS[label]) spread[STATS[label]] = Number(value)
  }
  const set = (block) => {
    const field = label => new RegExp(`\\*\\*${label}\\*\\*: (.+)`).exec(block)?.[1].trim() ?? ''
    return {
      author: block.split('\n')[0].trim(),
      record: /\*Record: (.+?)\*/.exec(block)?.[1] ?? '',
      item: named('items', field('Item')) ?? '',
      ability: named('abilities', field('Ability')) ?? '',
      moves: field('Moves').split(',').map(m => named('moves', m)).filter(Boolean),
    }
  }
  // "### Team 3 by author" blocks hold this Pokémon's set on each featured tournament team.
  const sets = md.split(/^### Team \d+ by /m).slice(1).map(set)
  // "### Build 1: 21 of 203 teams" blocks are its most common tournament sets, most used first.
  const builds = md.split(/^### Build \d+: /m).slice(1).map(set)
  const data = {
    moves: shares(md, 'Common Moves', 'moves', 8),
    abilities: shares(md, 'Common Abilities', 'abilities', 2),
    items: shares(md, 'Common Items', 'items', 3),
    nature: ladder?.[1] ?? 'Hardy',
    spread,
    spreadShare: ladder ? Math.round(Number(ladder[4])) : 0,
    natureShare: ladder ? Math.round(Number(ladder[2])) : 0,
    sets,
    builds,
  }
  cache.set(name, data)
  return data
}

const index = await page(`pokedex/${SINGLE}`)
const updated = /\*\*Data Updated\*\*: ([\d-]+)/.exec(index)?.[1] ?? ''
const usage = table(index, '## Best 50 Pokemon by Usage')
  .map(([, name, pct, winRate]) => ({ name: named('species', name.replaceAll('*', '')), usage: Math.round(parseFloat(pct)), winRate: Math.round(parseFloat(winRate) * 10) / 10 }))
  .filter(p => p.name)
  .slice(0, TOP)

const list = []
for (const p of usage) {
  const d = await pokemon(p.name)
  list.push({ ...p, moves: d.moves, abilities: d.abilities, items: d.items, nature: d.nature, natureShare: d.natureShare, spread: d.spread, spreadShare: d.spreadShare })
}

const top = table(await page('topteams'), '## Top Teams Table').map(([rank, author, record, ...rest]) => ({
  rank: Number(rank), author, record, archetypes: rest.at(-2), raw: rest.at(-1).split(',').map(s => s.trim()),
}))
const megas = top.map(t => t.raw.filter(n => /-Mega(-[XYZ])?$/.test(n)).length)

const teams = []
/** Members whose set is the common build, not the team's own sheet. */
const guessed = []
for (const t of top.slice(0, TOP_TEAMS)) {
  const members = []
  for (const raw of t.raw) {
    const species = baseName(raw)
    if (!species) continue
    const data = await pokemon(species)
    // A Mega has a page of its own with the team sheets ("Floette-Mega" for Floette-Eternal); spreads stay on the base page.
    const mega = raw !== species && /-Mega/.test(raw)
    const sheets = mega ? [...(await pokemon(raw)).sets, ...(await pokemon(raw.replace('-Eternal', ''))).sets] : data.sets
    // The sheet gives item, ability and moves; nature and stat points are the ladder's most common.
    // Less used Pokémon have no featured teams: they get their most common build, Mega when the team lists a Mega.
    const set = sheets.find(s => s.author === t.author && s.record === t.record)
      ?? data.builds.find(b => !!gen.items.get(calc.toID(b.item))?.megaStone === mega)
    if (!set) throw new Error(`No set for ${species} on ${t.author}'s ${t.record} team`)
    if (!set.author.startsWith(t.author)) guessed.push(`${t.author}: ${species}`)
    members.push({ species, item: set.item, ability: set.ability, nature: data.nature, moves: set.moves, sp: data.spread })
  }
  // The player's name is used above to find the team's sheets and is not kept: the data is published.
  teams.push({ rank: t.rank, record: t.record, archetypes: t.archetypes, members })
}

const meta = {
  format: NAME,
  source: 'Pikalytics',
  url: PIKALYTICS,
  updated,
  /** How many of the listed top tournament teams carry two or more Mega Stones. */
  doubleMega: { teams: megas.filter(n => n >= 2).length, of: megas.length },
  pokemon: list,
}
writeFileSync(new URL('../shared/meta.json', import.meta.url), JSON.stringify(meta, null, 1) + '\n')
writeFileSync(new URL('../shared/teams.json', import.meta.url), JSON.stringify(teams) + '\n')
console.log(`${list.length} Pokémon, ${teams.length} teams, updated ${updated}, double Mega ${meta.doubleMega.teams}/${meta.doubleMega.of}`)
console.log(`sets taken from common builds: ${guessed.join('; ') || 'none'}`)
console.log(teams.map(t => `${t.rank} ${t.record}: ${t.members.map(m => m.species).join(', ')}`).join('\n'))

// Every other Pokémon's speed. What is not found keeps its last known value, and a failure here
// does not stop the refresh: the files above are already written.
const file = new URL('../shared/spreads.json', import.meta.url)
const spreads = JSON.parse(readFileSync(file, 'utf8'))
let fresh = 0
try {
  for (const { name } of gen.species) {
    if (/-Mega(-|$)/.test(name) || list.some(p => p.name === name)) continue
    const d = await pokemon(name).catch((e) => {
      if (/HTTP 404/.test(e.message)) return null
      throw e
    })
    if (!d?.spreadShare) continue
    spreads[name] = { nature: d.nature, spe: d.spread.spe, sp: d.spread, share: d.spreadShare }
    fresh++
  }
}
catch (e) {
  console.warn(`Speeds of the other Pokémon stopped early: ${e.message}`)
}
writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(spreads).sort(([a], [b]) => (a < b ? -1 : 1)))) + '\n')
console.log(`speeds of ${fresh} other Pokémon`)

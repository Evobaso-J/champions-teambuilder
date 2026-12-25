// Does the win rate the site shows follow how good a team is? Ladder games pair players of like
// rating, so a team's own win rate there says little; the rating its players reach says more.
// For every team (six species) played by enough rated players in the cached replays (pnpm replays),
// plays it against the field as the site does and compares that win rate with their mean rating.
// Writes .replays/ladder[-plan-policy].json, to compare two bots on the same teams.
// Usage: pnpm ladder [gamesPerOpponent=6] [minPlayers=6] [--play=none,best] [--bring=model|habits] [--workers=N]
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { toID } from '@smogon/calc'
import type { Member } from '../shared/dex'
import { field } from '../shared/field'
import { bootstrap, readSheet } from '../shared/sheets'
import type { Spread } from '../shared/sheets'
import { playGame, playable, refused, settings } from '../shared/sim'
import { BO3 } from './regulation.mjs'
import { readReplays } from './replays.mjs'
import { parallel, serve } from './workers'

// Read by the parent and by each worker, which is started with the same flag.
const playFlag = process.argv.find(a => a.startsWith('--play='))
if (playFlag) {
  const [plan, policy] = playFlag.split('=')[1]!.split(',') as [typeof settings.plan.p1, typeof settings.policy.p1]
  settings.plan = { p1: plan, p2: plan }
  settings.policy = { p1: policy, p2: policy }
}

const bringFlag = process.argv.find(a => a.startsWith('--bring='))
if (bringFlag) {
  const bring = bringFlag.split('=')[1] as typeof settings.bring.p1
  settings.bring = { p1: bring, p2: bring }
}

interface Job { team: number, members: Member[], opponent: number, games: number }
interface Done { wins: number, refused: number }

function run({ team, members, opponent, games }: Job): Done {
  const before = refused.length
  let wins = 0
  for (let g = 0; g < games; g++) {
    // Seats alternate, as in scripts/baseline.ts.
    const seed = team * 1e6 + opponent * 1e3 + g
    wins += g % 2 ? 1 - playGame(field[opponent]!.members, members, seed) : playGame(members, field[opponent]!.members, seed)
  }
  return { wins, refused: refused.length - before }
}

const mean = (list: number[]) => list.reduce((sum, v) => sum + v, 0) / list.length

function pearson(x: number[], y: number[]) {
  const [mx, my] = [mean(x), mean(y)]
  const cross = x.reduce((sum, v, i) => sum + (v - mx) * (y[i]! - my), 0)
  return cross / Math.sqrt(x.reduce((sum, v) => sum + (v - mx) ** 2, 0) * y.reduce((sum, v) => sum + (v - my) ** 2, 0))
}

/** Ranks from 1, ties sharing their mean rank. */
function ranks(list: number[]) {
  const order = list.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v)
  const out = list.map(() => 0)
  for (let i = 0; i < order.length;) {
    let j = i
    while (j < order.length && order[j]!.v === order[i]!.v) j++
    for (let k = i; k < j; k++) out[order[k]!.i] = (i + j + 1) / 2
    i = j
  }
  return out
}
const spearman = (x: number[], y: number[]) => pearson(ranks(x), ranks(y))

/** A repeatable half for each player. */
const half = (player: string) => [...player].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0) & 1

async function main() {
  const flag = process.argv.find(a => a.startsWith('--workers='))
  const args = process.argv.slice(2).filter(a => a !== flag && a !== playFlag && a !== bringFlag)
  const games = Number(args[0] ?? 6)
  const minPlayers = Number(args[1] ?? 6)
  const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
  const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

  // Per team: the ratings of each player seen with it, and how often each sheet was shown.
  const seen = new Map<string, { players: Map<string, number[]>, sheets: Map<string, number> }>()
  for (const { log } of readReplays(BO3) as { log: string[] }[]) {
    const seats: Record<string, { player: string, rating: number, species: string[], sheet?: string }> = {}
    for (const line of log) {
      const [, cmd, a = '', b = '', , d = ''] = line.split('|')
      if (cmd === 'player' && b) seats[a] = { player: toID(b), rating: Number(d), species: [] }
      else if (cmd === 'poke') seats[a]?.species.push(toID(b.split(',')[0]!.replace(/-\*$/, '')))
      else if (cmd === 'showteam' && seats[a]) seats[a].sheet = line.split('|').slice(3).join('|')
      else if (cmd === 'turn') break
    }
    for (const { player, rating, species, sheet } of Object.values(seats)) {
      if (!rating || !sheet || species.length !== 6) continue
      const key = [...species].sort().join(',')
      const team = seen.get(key) ?? { players: new Map<string, number[]>(), sheets: new Map<string, number>() }
      team.players.set(player, [...(team.players.get(player) ?? []), rating])
      team.sheets.set(sheet, (team.sheets.get(sheet) ?? 0) + 1)
      seen.set(key, team)
    }
  }

  const teams = [...seen].flatMap(([key, { players, sheets }]) => {
    const halves: number[][] = [[], []]
    for (const [player, ratings] of players) halves[half(player)]!.push(mean(ratings))
    // Enough players on both sides of the split, so the measure can be checked against itself.
    if (halves[0]!.length < minPlayers / 2 || halves[1]!.length < minPlayers / 2) return []
    const [sheet] = [...sheets].reduce((a, b) => (b[1] > a[1] ? b : a))
    const members = readSheet(sheet, spreads).team
    return playable(members) ? [{ key, members, players: players.size, rating: mean(halves.flat()), halves: halves.map(mean) }] : []
  })
  if (teams.length < 3) throw new Error('too few teams with enough rated players: run pnpm replays first')

  const jobs: Job[] = teams.flatMap((t, team) => field.map((_, opponent) => ({ team, members: t.members, opponent, games })))
  const start = Date.now()
  const done = await parallel<Job, Done>(fileURLToPath(import.meta.url), [playFlag, bringFlag].flatMap(f => f ?? []), jobs, Number(flag?.split('=')[1] ?? availableParallelism()))
  const rows = teams.map((t, i) => {
    const mine = done.slice(i * field.length, (i + 1) * field.length)
    return { key: t.key, players: t.players, rating: Math.round(t.rating), halves: t.halves, simulated: mine.reduce((sum, d) => sum + d.wins, 0) / (games * field.length) }
  })
  const out = `ladder${playFlag ? `-${playFlag.split('=')[1]!.replace(',', '-')}` : ''}.json`
  writeFileSync(new URL(`../.replays/${out}`, import.meta.url), JSON.stringify(rows) + '\n')

  const split = pearson(rows.map(r => r.halves[0]!), rows.map(r => r.halves[1]!))
  const reliability = 2 * split / (1 + split)
  const stats = (sample: typeof rows) => [spearman(sample.map(r => r.simulated), sample.map(r => r.rating)), pearson(sample.map(r => r.simulated), sample.map(r => r.rating))]
  const [rank, linear] = stats(rows)
  const [rankCi, linearCi] = bootstrap(rows, stats)
  const sd = (list: number[]) => Math.sqrt(mean(list.map(v => (v - mean(list)) ** 2)))
  console.log(`${rows.length} teams with at least ${minPlayers} rated players, ${games * field.length} games each against the field`)
  console.log(`mean player rating: ${Math.round(mean(rows.map(r => r.rating)))}, spread between teams ${sd(rows.map(r => r.rating)).toFixed(0)}; repeatable ${reliability.toFixed(2)} (two halves of the players agree ${split.toFixed(2)})`)
  console.log(`simulated win rate: ${(100 * mean(rows.map(r => r.simulated))).toFixed(1)}%, spread between teams ${(100 * sd(rows.map(r => r.simulated))).toFixed(1)} points (chance alone: ${(100 * Math.sqrt(0.25 / (games * field.length))).toFixed(1)})`)
  console.log(`rank correlation with rating: ${rank!.toFixed(2)} (95% ${rankCi![0].toFixed(2)} to ${rankCi![1].toFixed(2)}); the most a perfect simulator could show: ${Math.sqrt(Math.max(0, reliability)).toFixed(2)}`)
  console.log(`linear correlation: ${linear!.toFixed(2)} (95% ${linearCi![0].toFixed(2)} to ${linearCi![1].toFixed(2)})`)
  console.log(`refused choices: ${done.reduce((sum, d) => sum + d.refused, 0)}`)
  console.log(`wrote .replays/${out} in ${((Date.now() - start) / 60000).toFixed(1)} minutes`)
}

if (process.argv[2] === '--child') serve(run)
else await main()

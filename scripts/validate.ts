// How well do simulated win rates predict real results? Takes real open-team-sheet games from the
// replay cache (pnpm replays), plays each pair of teams with the bot and compares with who won.
// Usage: pnpm validate [matchups=300] [gamesPerMatchup=10] [plan=all] [--workers=N] [--weights=file.json] [--policy=off|sample|best] [--bring=model|habits] [--depth=1] [--slip=0.15] [--out=file.json]
// `pnpm validate --compare=a.json,b.json` plays nothing: it compares two earlier runs on the same matchups.
// `pnpm validate --tournaments` takes the matchups from tournament matches (pnpm tournaments) instead of ladder replays.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Member } from '../shared/dex'
import { auc, bootstrap, compare, edge, readSheet, score } from '../shared/sheets'
import type { Row, Spread } from '../shared/sheets'
import { playGame, playable, refused, settings } from '../shared/sim'
import type { PlanMode as Mode, PolicyMode } from '../shared/sim'
import { BO3 } from './regulation.mjs'
import { readReplays } from './replays.mjs'
import { parallel, serve } from './workers'

interface Job { index: number, id: string, real: number, a: Member[], b: Member[], games: number, plan: Mode }
interface Done { prediction: number | null, ms: number, refused: number }

// Read by the parent and by each worker, which is started with the same flag.
const weightsFlag = process.argv.find(a => a.startsWith('--weights='))
const weightsFile = weightsFlag?.slice('--weights='.length)
if (weightsFile) settings.weights = JSON.parse(readFileSync(weightsFile, 'utf8'))
const policyFlag = process.argv.find(a => a.startsWith('--policy='))
const policy = policyFlag?.slice('--policy='.length) as PolicyMode | undefined
if (policy) settings.policy = { p1: policy, p2: policy }
const bringFlag = process.argv.find(a => a.startsWith('--bring='))
const bring = bringFlag?.slice('--bring='.length) as typeof settings.bring.p1 | undefined
if (bring) settings.bring = { p1: bring, p2: bring }
// --depth=<turns> and --slip=<bars>: how far the planner plays ahead and what a slip costs it (settings.depth, settings.slip).
const depthFlag = process.argv.find(a => a.startsWith('--depth='))
const depth = Number(depthFlag?.slice('--depth='.length) ?? settings.depth.p1)
settings.depth = { p1: depth, p2: depth }
const slipFlag = process.argv.find(a => a.startsWith('--slip='))
const slip = Number(slipFlag?.slice('--slip='.length) ?? 0)
settings.slip = { p1: slip, p2: slip }
// --out=<name>: the rows go to .replays/<name> instead of the name made from the flags, so two runs can be kept.
const outFlag = process.argv.find(a => a.startsWith('--out='))
const flags = [weightsFlag, policyFlag, bringFlag, depthFlag, slipFlag, outFlag].filter(f => f !== undefined)

interface Sheet { player: string, decklist?: { id: string, item: string | null, ability: string, attacks: string[], nature: string | null }[] }
interface Tournament { id: string, standings: Sheet[], pairings: { round: number, phase: number, player1: string, player2?: string, winner: string | number }[] }
type Read = ReturnType<typeof readSheet>
interface Match { id: string, real: number, a: Read, b: Read }

/** A Limitless team sheet as a team. Unlike a replay's sheet it states the nature, so that one is kept. */
function readDecklist(decklist: NonNullable<Sheet['decklist']>, spreads: Record<string, Spread>): Read {
  const read = readSheet(decklist.map(m => `|${m.id}|${m.item ?? ''}|${m.ability}|${m.attacks.join(',')}`).join(']'), spreads)
  read.team.forEach((member, i) => (member.nature = decklist[i]!.nature || member.nature))
  return read
}

/** Every tournament match with a winner and both team sheets, oldest tournament first. */
function tournamentMatches(spreads: Record<string, Spread>): Match[] {
  const file = new URL('../.replays/tournaments.json', import.meta.url)
  if (!existsSync(file)) throw new Error('no tournaments on disk: run pnpm tournaments first')
  return (JSON.parse(readFileSync(file, 'utf8')) as Tournament[]).flatMap(({ id, standings, pairings }) => {
    const sheets = new Map(standings.flatMap(s => (s.decklist?.length ? [[s.player, s.decklist] as const] : [])))
    return pairings.flatMap(({ round, phase, player1, player2, winner }) => {
      const [a, b] = [sheets.get(player1), sheets.get(player2 ?? '')]
      // A bye, a tie or a double loss has no winner's name.
      if (!a || !b || (winner !== player1 && winner !== player2)) return []
      return [{ id: `${id}-${phase}-${round}-${player1}-${player2}`, real: winner === player1 ? 1 : 0, a: readDecklist(a, spreads), b: readDecklist(b, spreads) }]
    })
  })
}

/** Every replay with a winner and both team sheets, by id. */
function replayMatches(spreads: Record<string, Spread>): Match[] {
  return readReplays(BO3)
    .flatMap(({ id, log }) => {
      const sheets = ['p1', 'p2'].map(p => log.find(l => l.startsWith(`|showteam|${p}|`))?.split('|').slice(3).join('|'))
      const winner = log.find(l => l.startsWith('|win|'))?.slice(5)
      const seat = ['p1', 'p2'].findIndex(p => log.some(l => l.startsWith(`|player|${p}|${winner}|`)))
      return sheets[0] && sheets[1] && winner && seat >= 0 ? [{ id, real: seat === 0 ? 1 : 0, sheets: sheets as string[] }] : []
    })
    .sort((x, y) => (x.id < y.id ? -1 : 1))
    .map(({ id, real, sheets }) => ({ id, real, a: readSheet(sheets[0]!, spreads), b: readSheet(sheets[1]!, spreads) }))
}

function run({ index, a, b, games, plan }: Job): Done {
  settings.plan = { p1: plan, p2: plan }
  const before = refused.length
  const start = Date.now()
  let wins = 0
  let prediction: number | null = null
  try {
    for (let g = 0; g < games; g++) {
      // Seats alternate, as in scripts/baseline.ts.
      wins += g % 2 ? 1 - playGame(b, a, index * 1000 + g) : playGame(a, b, index * 1000 + g)
    }
    prediction = wins / games
  }
  catch (error) {
    console.error(`matchup ${index}: ${error}`)
  }
  return { prediction, ms: Date.now() - start, refused: refused.length - before }
}

const percent = (x: number) => `${(100 * x).toFixed(1)}%`

function printComparison(files: string[]) {
  const [a, b] = files.map(file => JSON.parse(readFileSync(file, 'utf8')) as Row[])
  const result = compare(a!, b!)
  if (!result.n) throw new Error('the two files share no matchup')
  console.log(`${result.n} matchups in common (a: ${a!.length}, b: ${b!.length})`)
  for (const [name, file, s] of [['a', files[0], result.a], ['b', files[1], result.b]] as const) {
    console.log(`${name} ${file}: AUC ${s.auc.toFixed(3)}, accuracy ${percent(s.accuracy)}, Brier ${s.brier.toFixed(3)}`)
  }
  const line = (name: string, { value, ci }: { value: number, ci: [number, number] }, format: (x: number) => string) => {
    const signed = (x: number) => `${x > 0 ? '+' : ''}${format(x)}`
    console.log(`b − a ${name}: ${signed(value)} (95% ${signed(ci[0])} to ${signed(ci[1])})`)
  }
  line('AUC', result.diff.auc, x => x.toFixed(3))
  line('accuracy', result.diff.accuracy, percent)
  line('Brier', result.diff.brier, x => x.toFixed(3))
}

async function main() {
  const compared = process.argv.find(a => a.startsWith('--compare='))
  if (compared) return printComparison(compared.slice('--compare='.length).split(','))
  const flag = process.argv.find(a => a.startsWith('--workers='))
  const tournaments = process.argv.includes('--tournaments')
  const args = process.argv.slice(2).filter(a => a !== flag && a !== '--tournaments' && !flags.includes(a))
  const matchups = Number(args[0] ?? 300)
  const games = Number(args[1] ?? 10)
  const plan = (args[2] ?? 'all') as Mode
  const workers = Number(flag?.split('=')[1] ?? availableParallelism())

  // Written by `pnpm spreads`.
  const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
  const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}
  const eligible = (tournaments ? tournamentMatches(spreads) : replayMatches(spreads)).slice(0, matchups)

  const jobs: Job[] = []
  let roleNatures = 0
  let roleSpreads = 0
  let members = 0
  for (const { id, real, a, b } of eligible) {
    if (!playable(a.team) || !playable(b.team)) continue
    roleNatures += a.roleNatures + b.roleNatures
    roleSpreads += a.roleSpreads + b.roleSpreads
    members += a.team.length + b.team.length
    jobs.push({ index: jobs.length, id, real, a: a.team, b: b.team, games, plan })
  }

  const start = Date.now()
  const done = await parallel<Job, Done>(fileURLToPath(import.meta.url), flags, jobs, workers)
  const wall = Date.now() - start

  const rows = jobs.flatMap(({ index, id, real }) => {
    const prediction = done[index]?.prediction
    return prediction == null ? [] : [{ id, real, prediction }]
  })
  const n = rows.length
  if (!n) throw new Error('no matchup to score: run pnpm replays or pnpm tournaments first')
  const out = outFlag?.slice('--out='.length) ?? `${['validate', tournaments && 'tournaments', weightsFile && basename(weightsFile, '.json'), policy && `policy-${policy}`, bring && `bring-${bring}`].filter(Boolean).join('-')}.json`
  writeFileSync(new URL(`../.replays/${out}`, import.meta.url), JSON.stringify(rows) + '\n')

  const { accuracy, brier } = score(rows)
  const [interval] = bootstrap(rows, sample => [auc(sample)])
  console.log(`${n} matchups used, ${eligible.length - n} skipped, ${games} games each, plan "${plan}"`)
  console.log(`members with nature and stat points from Pikalytics: ${members - roleNatures - roleSpreads} of ${members}`)
  console.log(`members with stat points from Pikalytics, nature by role: ${roleNatures}; both by role: ${roleSpreads}`)
  console.log(`real p1 win share: ${percent(rows.reduce((sum, r) => sum + r.real, 0) / n)}`)
  console.log(`AUC: ${auc(rows).toFixed(3)} (95% ${interval![0].toFixed(3)} to ${interval![1].toFixed(3)})`)
  console.log(`accuracy: ${percent(accuracy)} (± ${(196 * Math.sqrt(accuracy * (1 - accuracy) / n)).toFixed(1)})`)
  console.log(`Brier score: ${brier.toFixed(3)} (always 0.5: 0.250)`)
  if (games > 1) {
    const { raw, clean, luck } = edge(rows, games)
    const [rawInterval, cleanInterval] = bootstrap(rows, (sample) => { const e = edge(sample, games); return [e.raw, e.clean] })
    const range = (i: [number, number]) => `95% ${i[0].toFixed(2)} to ${i[1].toFixed(2)}`
    console.log(`a simulated point over 50% is worth ${raw.toFixed(2)} real ones (${range(rawInterval!)}); with the luck of ${games} games taken out, ${clean.toFixed(2)} (${range(cleanInterval!)})`)
    console.log(`luck of ${games} games: ${percent(luck)} of the spread between simulated win rates`)
  }
  console.log(`refused choices: ${done.reduce((sum, d) => sum + d.refused, 0)}`)
  const cpu = done.reduce((sum, d) => sum + d.ms, 0)
  console.log(`ms per game: ${(cpu / (jobs.length * games)).toFixed(0)} inside a worker, ${(wall / (jobs.length * games)).toFixed(0)} overall with ${workers} workers`)
}

if (process.argv[2] === '--child') serve(run)
else await main()

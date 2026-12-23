// How well do simulated win rates predict real results? Takes real open-team-sheet games from the
// replay cache (pnpm replays), plays each pair of teams with the bot and compares with who won.
// Usage: pnpm validate [matchups=300] [gamesPerMatchup=10] [plan=all] [--workers=N] [--weights=file.json] [--policy=off|sample|best]
// `pnpm validate --compare=a.json,b.json` plays nothing: it compares two earlier runs on the same matchups.
import { fork } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Member } from '../shared/dex'
import { auc, bootstrap, compare, readSheet, score } from '../shared/sheets'
import type { Row, Spread } from '../shared/sheets'
import { playGame, playable, refused, settings } from '../shared/sim'
import type { PolicyMode } from '../shared/sim'
import { readReplays } from './replays.mjs'

type Mode = 'none' | 'few' | 'all'
interface Job { index: number, id: string, real: number, a: Member[], b: Member[], games: number, plan: Mode }
interface Done { index: number, prediction: number | null, ms: number, refused: number }

// Read by the parent and by each worker, which is started with the same flag.
const weightsFlag = process.argv.find(a => a.startsWith('--weights='))
const weightsFile = weightsFlag?.slice('--weights='.length)
if (weightsFile) settings.weights = JSON.parse(readFileSync(weightsFile, 'utf8'))
const policyFlag = process.argv.find(a => a.startsWith('--policy='))
const policy = policyFlag?.slice('--policy='.length) as PolicyMode | undefined
if (policy) settings.policy = { p1: policy, p2: policy }
const flags = [weightsFlag, policyFlag].filter(f => f !== undefined)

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
  return { index, prediction, ms: Date.now() - start, refused: refused.length - before }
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
  const args = process.argv.slice(2).filter(a => a !== flag && !flags.includes(a))
  const matchups = Number(args[0] ?? 300)
  const games = Number(args[1] ?? 10)
  const plan = (args[2] ?? 'all') as Mode
  const workers = Number(flag?.split('=')[1] ?? availableParallelism())

  const eligible = readReplays('gen9championsvgc2026regmdbo3')
    .flatMap(({ id, log }) => {
      const sheets = ['p1', 'p2'].map(p => log.find(l => l.startsWith(`|showteam|${p}|`))?.split('|').slice(3).join('|'))
      const winner = log.find(l => l.startsWith('|win|'))?.slice(5)
      return sheets[0] && sheets[1] && winner ? [{ id, log, winner, sheets: sheets as string[] }] : []
    })
    .sort((x, y) => (x.id < y.id ? -1 : 1))
    .slice(0, matchups)

  // Written by `pnpm spreads`.
  const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
  const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

  const jobs: Job[] = []
  let roleNatures = 0
  let roleSpreads = 0
  let members = 0
  for (const { id, log, winner, sheets } of eligible) {
    const seat = ['p1', 'p2'].findIndex(p => log.some(l => l.startsWith(`|player|${p}|${winner}|`)))
    const [a, b] = sheets.map(sheet => readSheet(sheet, spreads))
    if (seat < 0 || !playable(a!.team) || !playable(b!.team)) continue
    roleNatures += a!.roleNatures + b!.roleNatures
    roleSpreads += a!.roleSpreads + b!.roleSpreads
    members += a!.team.length + b!.team.length
    jobs.push({ index: jobs.length, id, real: seat === 0 ? 1 : 0, a: a!.team, b: b!.team, games, plan })
  }

  const done: Done[] = []
  const queue = [...jobs]
  const start = Date.now()
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--child', ...flags], { execArgv: ['--import', 'jiti/register'] })
    const next = () => {
      const job = queue.shift()
      if (job) child.send(job)
      else child.disconnect()
    }
    child.on('message', (result: Done) => {
      done[result.index] = result
      next()
    })
    child.on('error', reject)
    child.on('exit', code => (code ? reject(new Error(`worker exited with code ${code}`)) : resolve()))
    next()
  })))
  const wall = Date.now() - start

  const rows = jobs.flatMap(({ index, id, real }) => {
    const prediction = done[index]?.prediction
    return prediction == null ? [] : [{ id, real, prediction }]
  })
  const n = rows.length
  if (!n) throw new Error('no matchup to score: run pnpm replays first')
  const out = `${['validate', weightsFile && basename(weightsFile, '.json'), policy && `policy-${policy}`].filter(Boolean).join('-')}.json`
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
  console.log(`refused choices: ${done.reduce((sum, d) => sum + d.refused, 0)}`)
  const cpu = done.reduce((sum, d) => sum + d.ms, 0)
  console.log(`ms per game: ${(cpu / (jobs.length * games)).toFixed(0)} inside a worker, ${(wall / (jobs.length * games)).toFixed(0)} overall with ${workers} workers`)
}

if (process.argv[2] === '--child') process.on('message', (job: Job) => process.send!(run(job)))
else await main()

// How well do simulated win rates predict real results? Takes real open-team-sheet games from the
// replay cache (pnpm replays), plays each pair of teams with the bot and compares with who won.
// Usage: pnpm validate [matchups=300] [gamesPerMatchup=10] [plan=all] [--workers=N] [--weights=file.json]
import { fork } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Member } from '../shared/dex'
import { auc, readSheet } from '../shared/sheets'
import { playGame, playable, refused, settings } from '../shared/sim'
import { readReplays } from './replays.mjs'

type Mode = 'none' | 'few' | 'all'
interface Job { index: number, id: string, real: number, a: Member[], b: Member[], games: number, plan: Mode }
interface Done { index: number, prediction: number | null, ms: number, refused: number }

// Read by the parent and by each worker, which is started with the same flag.
const weightsFlag = process.argv.find(a => a.startsWith('--weights='))
const weightsFile = weightsFlag?.slice('--weights='.length)
if (weightsFile) settings.weights = JSON.parse(readFileSync(weightsFile, 'utf8'))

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

async function main() {
  const flag = process.argv.find(a => a.startsWith('--workers='))
  const args = process.argv.slice(2).filter(a => a !== flag && a !== weightsFlag)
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

  const jobs: Job[] = []
  let fallbacks = 0
  let members = 0
  for (const { id, log, winner, sheets } of eligible) {
    const seat = ['p1', 'p2'].findIndex(p => log.some(l => l.startsWith(`|player|${p}|${winner}|`)))
    const [a, b] = sheets.map(readSheet)
    if (seat < 0 || !playable(a!.team) || !playable(b!.team)) continue
    fallbacks += a!.fallbacks + b!.fallbacks
    members += a!.team.length + b!.team.length
    jobs.push({ index: jobs.length, id, real: seat === 0 ? 1 : 0, a: a!.team, b: b!.team, games, plan })
  }

  const done: Done[] = []
  const queue = [...jobs]
  const start = Date.now()
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, () => new Promise<void>((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), ['--child', ...(weightsFlag ? [weightsFlag] : [])], { execArgv: ['--import', 'jiti/register'] })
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
  const out = weightsFile ? `validate-${basename(weightsFile, '.json')}.json` : 'validate.json'
  writeFileSync(new URL(`../.replays/${out}`, import.meta.url), JSON.stringify(rows) + '\n')

  const mean = (f: (r: typeof rows[number]) => number) => rows.reduce((sum, r) => sum + f(r), 0) / n
  const accuracy = mean(r => (r.prediction === 0.5 ? 0.5 : Number((r.prediction > 0.5) === (r.real === 1))))
  const percent = (x: number) => `${(100 * x).toFixed(1)}%`
  console.log(`${n} matchups used, ${eligible.length - n} skipped, ${games} games each, plan "${plan}"`)
  console.log(`members on fallback spreads: ${fallbacks} of ${members}`)
  console.log(`real p1 win share: ${percent(mean(r => r.real))}`)
  console.log(`AUC: ${auc(rows).toFixed(3)}`)
  console.log(`accuracy: ${percent(accuracy)} (± ${(196 * Math.sqrt(accuracy * (1 - accuracy) / n)).toFixed(1)})`)
  console.log(`Brier score: ${mean(r => (r.prediction - r.real) ** 2).toFixed(3)} (always 0.5: 0.250)`)
  console.log(`refused choices: ${done.reduce((sum, d) => sum + d.refused, 0)}`)
  const cpu = done.reduce((sum, d) => sum + d.ms, 0)
  console.log(`ms per game: ${(cpu / (jobs.length * games)).toFixed(0)} inside a worker, ${(wall / (jobs.length * games)).toFixed(0)} overall with ${workers} workers`)
}

if (process.argv[2] === '--child') process.on('message', (job: Job) => process.send!(run(job)))
else await main()

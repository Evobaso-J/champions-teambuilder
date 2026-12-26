// Does a bot show why a team loses more clearly than another? Field teams play the field as the site does,
// several times over with different luck, and each run is read as the page reads it: the win rate against each
// opponent, the Pokémon the result hangs on (`weights`) and who knocks the team out (`killer`). A cause that is
// really there shows again in the next run: the script reports how far the runs agree, and how much of the spread
// between the opponents is more than the luck of that many games.
// Usage: pnpm causes [teams=2] [gamesPerOpponent=6] [runs=2] [plan=none] [--depth=1] [--slip=0.15] [--out=file.json] [--workers=N]
// The rows go to .replays/<out> (causes.json when left out).
import { writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import type { Battle } from '@pkmn/sim'
import { field, schedule } from '../shared/field'
import type { Job } from '../shared/field'
import { addGame, errors, falls, killer, pattern, weights } from '../shared/reasons'
import { playGame, settings } from '../shared/sim'
import type { PlanMode } from '../shared/sim'
import { parallel, serve } from './workers'

interface Game extends Job { team: number }
interface Done { result: number, errors: number, brought: string[], falls: string[], ms: number }

// Read by the parent and by each worker, which is started with the same arguments.
const argv = process.argv.slice(2).filter(a => a !== '--child')
const named = (name: string) => argv.find(a => a.startsWith(`--${name}=`))?.split('=')[1]
const args = argv.filter(a => !a.startsWith('--'))
const TEAMS = Number(args[0] ?? 2)
const GAMES = Number(args[1] ?? 6)
const RUNS = Number(args[2] ?? 2)
const plan = (args[3] ?? 'none') as PlanMode
settings.plan = { p1: plan, p2: plan }
const slip = Number(named('slip') ?? 0)
settings.slip = { p1: slip, p2: slip }
const depth = Number(named('depth') ?? settings.depth.p1)
settings.depth = { p1: depth, p2: depth }

/** One game, as app/workers/sim.worker.ts plays it. */
function run({ team, opponent, seed, swap }: Game): Done {
  const seat = swap ? 'p2' : 'p1'
  let log: string[] = []
  let brought: string[] | undefined
  const see = (battle: Battle) => (brought ??= battle[seat].pokemon.map(p => p.set.species!))
  const [mine, foe] = [field[team]!.members, field[opponent]!.members]
  const start = Date.now()
  const result = swap ? 1 - playGame(foe, mine, seed, l => (log = l), see) : playGame(mine, foe, seed, l => (log = l), see)
  return { result, errors: errors(log), brought: brought ?? [], falls: falls(log, seat), ms: Date.now() - start }
}

const mean = (xs: number[]) => xs.reduce((sum, x) => sum + x, 0) / xs.length
/** Pearson's correlation. */
function correlation(xs: number[], ys: number[]) {
  const [mx, my] = [mean(xs), mean(ys)]
  const cov = mean(xs.map((x, i) => (x - mx) * (ys[i]! - my)))
  return cov / Math.sqrt(mean(xs.map(x => (x - mx) ** 2)) * mean(ys.map(y => (y - my) ** 2)))
}

async function main() {
  // One schedule cut into runs: each run has its own luck and both seats as often.
  const perRun = GAMES * field.length
  const jobs: Game[] = Array.from({ length: TEAMS }, (_, team) => schedule(perRun * RUNS).map(job => ({ ...job, team }))).flat()
  const done = await parallel<Game, Done>(fileURLToPath(import.meta.url), argv, jobs, Number(named('workers') ?? availableParallelism()))

  const rows = []
  for (let team = 0; team < TEAMS; team++) {
    for (let r = 0; r < RUNS; r++) {
      const patterns = field.map(pattern)
      const played = field.map(() => ({ games: 0, wins: 0 }))
      jobs.forEach((job, i) => {
        if (job.team !== team || Math.floor(job.game / perRun) !== r) return
        const d = done[i]!
        addGame(patterns[job.opponent]!, d.result, d.brought, d.falls)
        played[job.opponent]!.games++
        played[job.opponent]!.wins += d.result
      })
      rows.push({
        team,
        run: r,
        rates: played.map(p => p.wins / p.games),
        weights: weights(patterns, played).map(w => ({ mine: w.mine, gap: w.gap })),
        killers: patterns.map(p => killer(p)?.foe ?? ''),
      })
    }
  }
  writeFileSync(new URL(`../.replays/${named('out') ?? 'causes.json'}`, import.meta.url), JSON.stringify(rows) + '\n')

  for (const row of rows) {
    console.log(`team ${row.team} run ${row.run}: ${(100 * mean(row.rates)).toFixed(0)}% | ${row.rates.map(x => (100 * x).toFixed(0)).join(' ')} | hangs on: ${row.weights.map(w => `${w.mine} ${(100 * w.gap).toFixed(0)}`).join(', ') || '-'} | knocked out by: ${row.killers.map(k => k || '-').join(' ')}`)
  }
  // The spread between the opponents of one run, against what the luck of GAMES games alone would spread them.
  const spread = mean(rows.map(({ rates }) => mean(rates.map(x => (x - mean(rates)) ** 2))))
  const luck = mean(rows.flatMap(({ rates }) => rates.map(x => x * (1 - x) / GAMES)))
  // Every pair of runs of the same team.
  const pairs = rows.flatMap(a => rows.filter(b => b.team === a.team && b.run > a.run).map(b => [a, b] as const))
  const centred = (rates: number[]) => rates.map(x => x - mean(rates))
  const same = (a: string[], b: string[]) => a.filter(x => x && b.includes(x)).length
  console.log(`plan "${plan}", depth ${depth}, slip ${slip}: ${TEAMS} teams, ${RUNS} runs of ${GAMES} games an opponent`)
  console.log(`spread of the win rate between opponents: ${(100 * Math.sqrt(spread)).toFixed(1)} points, of which luck ${(100 * Math.sqrt(luck)).toFixed(1)}; more than luck: ${(100 * Math.sqrt(Math.max(0, spread - luck))).toFixed(1)}`)
  if (pairs.length) {
    console.log(`two runs agree on the opponents: correlation ${correlation(pairs.flatMap(([a]) => centred(a.rates)), pairs.flatMap(([, b]) => centred(b.rates))).toFixed(2)} over ${pairs.length * field.length} pairs of rates`)
    console.log(`Pokémon the result hangs on: ${mean(rows.map(r => r.weights.length)).toFixed(1)} named a run, ${mean(pairs.map(([a, b]) => same(a.weights.map(w => w.mine), b.weights.map(w => w.mine)))).toFixed(1)} named by both runs of a pair`)
    console.log(`who knocks the team out: ${mean(rows.map(r => r.killers.filter(Boolean).length)).toFixed(1)} opponents with one named a run, ${mean(pairs.map(([a, b]) => a.killers.filter((k, i) => k && k === b.killers[i]).length)).toFixed(1)} with the same one in both runs`)
  }
  console.log(`errors per game: ${mean(done.map(d => d.errors)).toFixed(2)}; ms per game: ${mean(done.map(d => d.ms)).toFixed(0)}`)
}

if (process.argv[2] === '--child') serve(run)
else await main()

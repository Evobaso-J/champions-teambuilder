// Is one way of planning stronger than another? Every field team plays itself, one side on plan A
// and the other on plan B, alternating seats. Above 50% means A wins more with the same team.
// With --policy=<A>,<B> the sides differ in who picks the moves instead (off, sample or best), on plan A and plan B (plan A when B is left out).
// With --guide=<A>,<B> they differ in how the planner uses the model (off, candidates, opponent, on, random or switch), likewise.
// With --switch-odds=<p> a side on `switch` tries a switch only when the model's p(switch) is at least p.
// With --depth=<A>,<B> the sides' planners play that many turns ahead (B as A when left out).
// With --bring=<A>,<B> they differ in who picks the four and the leads (model or habits; B as A when left out), likewise.
// With --slip=<A>,<B> the sides' planners take that much off an option per slip (settings.slip; 0 when left out).
// With --weights=<fileA>,<fileB> they differ in the weights `standing()` judges a position by (a file from pnpm train; empty for shared/weights.json).
// Usage: pnpm duel [gamesPerTeam=20] [planA=all] [planB=none] [tries] [--policy=best,off] [--guide=on,off] [--switch-odds=0.1] [--depth=4,2] [--bring=model,habits] [--slip=0.15,0] [--weights=a.json,] [--workers=N]   (plans: none, few, all or matrix)
import { readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { field } from '../shared/field'
import { playGame, refused, settings } from '../shared/sim'
import type { GuideMode, PlanMode as Mode, PolicyMode } from '../shared/sim'
import { parallel, serve } from './workers'

interface Job { team: number, g: number }
interface Done { result: number, ms: number, refused: string[] }

// Read by the parent and by each worker, which is started with the same arguments.
const argv = process.argv.slice(2).filter(a => a !== '--child')
const flag = argv.find(a => a.startsWith('--policy='))
const guide = argv.find(a => a.startsWith('--guide='))
const workersFlag = argv.find(a => a.startsWith('--workers='))
const oddsFlag = argv.find(a => a.startsWith('--switch-odds='))
const depthFlag = argv.find(a => a.startsWith('--depth='))
const weightsFlag = argv.find(a => a.startsWith('--weights='))
const bringFlag = argv.find(a => a.startsWith('--bring='))
const slipFlag = argv.find(a => a.startsWith('--slip='))
const args = argv.filter(a => a !== flag && a !== guide && a !== workersFlag && a !== oddsFlag && a !== depthFlag && a !== weightsFlag && a !== bringFlag && a !== slipFlag)
const [weightsA, weightsB] = (weightsFlag?.slice('--weights='.length).split(',') ?? [])
  .map(file => (file ? JSON.parse(readFileSync(file, 'utf8')) as typeof settings.weights : undefined))
const [policyA = 'off', policyB = 'off'] = (flag?.slice('--policy='.length).split(',') ?? []) as PolicyMode[]
const [guideA = 'off', guideB = 'off'] = (guide?.slice('--guide='.length).split(',') ?? []) as GuideMode[]
const [bringA = settings.bring.p1, bringB = bringA] = (bringFlag?.slice('--bring='.length).split(',') ?? []) as (typeof settings.bring.p1)[]
const GAMES = Number(args[0] ?? 20)
const A = (args[1] ?? 'all') as Mode
const B = (args[2] ?? (flag || guide || bringFlag ? A : 'none')) as Mode
settings.tries = Number(args[3] ?? settings.tries)
settings.switchOdds = Number(oddsFlag?.split('=')[1] ?? settings.switchOdds)
const [depthA = settings.depth.p1, depthB = depthA] = depthFlag?.split('=')[1]!.split(',').map(Number) ?? []
const [slipA = 0, slipB = 0] = slipFlag?.split('=')[1]!.split(',').map(Number) ?? []

/** One game, won or lost by side A. */
function run({ team, g }: Job): Done {
  const first = g % 2 === 0
  settings.plan = first ? { p1: A, p2: B } : { p1: B, p2: A }
  settings.policy = first ? { p1: policyA, p2: policyB } : { p1: policyB, p2: policyA }
  settings.depth = first ? { p1: depthA, p2: depthB } : { p1: depthB, p2: depthA }
  settings.slip = first ? { p1: slipA, p2: slipB } : { p1: slipB, p2: slipA }
  settings.guide = first ? { p1: guideA, p2: guideB } : { p1: guideB, p2: guideA }
  settings.bring = first ? { p1: bringA, p2: bringB } : { p1: bringB, p2: bringA }
  settings.weightsBy = first ? { p1: weightsA, p2: weightsB } : { p1: weightsB, p2: weightsA }
  const before = refused.length
  const start = Date.now()
  const { members } = field[team]!
  const result = playGame(members, members, team * 1000 + g)
  return { result: first ? result : 1 - result, ms: Date.now() - start, refused: refused.slice(before) }
}

async function main() {
  const workers = Number(workersFlag?.split('=')[1] ?? availableParallelism())
  const jobs: Job[] = field.flatMap((_, team) => Array.from({ length: GAMES }, (_, g) => ({ team, g })))
  const start = Date.now()
  const done = await parallel<Job, Done>(fileURLToPath(import.meta.url), argv, jobs, workers)
  const wall = Date.now() - start

  const games = done.length
  const rate = done.reduce((sum, d) => sum + d.result, 0) / games
  const refusals = done.flatMap(d => d.refused)
  const sides = guide ? ['guide', guideA, guideB] : flag ? ['policy', policyA, policyB] : bringFlag ? ['bring', bringA, bringB] : undefined
  const [nameA, nameB] = sides ? [`${sides[0]} "${sides[1]}"`, `${sides[0]} "${sides[2]}"`] : [`plan "${A}"`, `"${B}"`]
  console.log(`${nameA} against ${nameB}${sides ? ` on plan "${A}"${B === A ? '' : ` against plan "${B}"`}` : ''}: "${sides ? sides[1] : A}" wins ${(100 * rate).toFixed(1)}% of ${games} mirror games (± ${(196 * Math.sqrt(rate * (1 - rate) / games)).toFixed(1)})`)
  console.log(`refused choices: ${refusals.length}`, [...new Set(refusals)].slice(0, 5))
  const cpu = done.reduce((sum, d) => sum + d.ms, 0)
  console.log(`ms per game: ${(cpu / games).toFixed(0)} inside a worker, ${(wall / games).toFixed(0)} overall with ${workers} workers`)
}

if (process.argv[2] === '--child') serve(run)
else await main()

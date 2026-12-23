// Is one way of planning stronger than another? Every field team plays itself, one side on plan A
// and the other on plan B, alternating seats. Above 50% means A wins more with the same team.
// With --policy=<A>,<B> the sides differ in who picks the moves instead (off, sample or best), both on plan A.
// With --guide=<A>,<B> they differ in how the planner uses the model (off, candidates, opponent, on or random), both on plan A.
// Usage: pnpm duel [gamesPerTeam=20] [planA=all] [planB=none] [tries] [--policy=best,off] [--guide=on,off]   (plans: none, few or all)
import { field } from '../shared/field'
import { playGame, refused, settings } from '../shared/sim'
import type { GuideMode, PolicyMode } from '../shared/sim'

const flag = process.argv.find(a => a.startsWith('--policy='))
const guide = process.argv.find(a => a.startsWith('--guide='))
const args = process.argv.slice(2).filter(a => a !== flag && a !== guide)
const [policyA = 'off', policyB = 'off'] = (flag?.slice('--policy='.length).split(',') ?? []) as PolicyMode[]
const [guideA = 'off', guideB = 'off'] = (guide?.slice('--guide='.length).split(',') ?? []) as GuideMode[]
const GAMES = Number(args[0] ?? 20)
type Mode = 'none' | 'few' | 'all'
const A = (args[1] ?? 'all') as Mode
const B = (flag || guide ? A : args[2] ?? 'none') as Mode
settings.tries = Number(args[3] ?? settings.tries)
let wins = 0
let games = 0
const start = Date.now()
for (const [i, team] of field.entries()) {
  for (let g = 0; g < GAMES; g++) {
    const first = g % 2 === 0
    settings.plan = first ? { p1: A, p2: B } : { p1: B, p2: A }
    settings.policy = first ? { p1: policyA, p2: policyB } : { p1: policyB, p2: policyA }
    settings.guide = first ? { p1: guideA, p2: guideB } : { p1: guideB, p2: guideA }
    const result = playGame(team.members, team.members, i * 1000 + g)
    wins += first ? result : 1 - result
    games++
  }
}
const rate = wins / games
const sides = guide ? ['guide', guideA, guideB] : flag ? ['policy', policyA, policyB] : undefined
const [nameA, nameB] = sides ? [`${sides[0]} "${sides[1]}"`, `${sides[0]} "${sides[2]}"`] : [`plan "${A}"`, `"${B}"`]
console.log(`${nameA} against ${nameB}${sides ? ` on plan "${A}"` : ''}: "${sides ? sides[1] : A}" wins ${(100 * rate).toFixed(1)}% of ${games} mirror games (± ${(196 * Math.sqrt(rate * (1 - rate) / games)).toFixed(1)}), ${((Date.now() - start) / games).toFixed(0)} ms per game`)
console.log(`refused choices: ${refused.length}`, [...new Set(refused)].slice(0, 5))

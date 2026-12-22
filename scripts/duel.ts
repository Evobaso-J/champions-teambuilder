// Is one way of planning stronger than another? Every field team plays itself, one side on plan A
// and the other on plan B, alternating seats. Above 50% means A wins more with the same team.
// Usage: pnpm duel [gamesPerTeam=20] [planA=all] [planB=none] [tries]   (plans: none, few or all)
import { field } from '../shared/field'
import { playGame, refused, settings } from '../shared/sim'

const GAMES = Number(process.argv[2] ?? 20)
type Mode = 'none' | 'few' | 'all'
const A = (process.argv[3] ?? 'all') as Mode
const B = (process.argv[4] ?? 'none') as Mode
settings.tries = Number(process.argv[5] ?? settings.tries)
let wins = 0
let games = 0
const start = Date.now()
for (const [i, team] of field.entries()) {
  for (let g = 0; g < GAMES; g++) {
    const first = g % 2 === 0
    settings.plan = first ? { p1: A, p2: B } : { p1: B, p2: A }
    const result = playGame(team.members, team.members, i * 1000 + g)
    wins += first ? result : 1 - result
    games++
  }
}
const rate = wins / games
console.log(`plan "${A}" against "${B}": "${A}" wins ${(100 * rate).toFixed(1)}% of ${games} mirror games (± ${(196 * Math.sqrt(rate * (1 - rate) / games)).toFixed(1)}), ${((Date.now() - start) / games).toFixed(0)} ms per game`)
console.log(`refused choices: ${refused.length}`, [...new Set(refused)].slice(0, 5))

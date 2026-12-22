// Does looking ahead make the bot stronger? Every field team plays itself, one side planning
// and the other not, alternating seats. Above 50% means the planner wins more with the same team.
// Usage: pnpm duel [gamesPerTeam=20] [depth] [tries]
import { field } from '../shared/field'
import { playGame, refused, settings } from '../shared/sim'

const GAMES = Number(process.argv[2] ?? 20)
settings.depth = Number(process.argv[3] ?? settings.depth)
settings.tries = Number(process.argv[4] ?? settings.tries)
let wins = 0
let games = 0
const start = Date.now()
for (const [i, team] of field.entries()) {
  for (let g = 0; g < GAMES; g++) {
    const first = g % 2 === 0
    settings.plan = { p1: first, p2: !first }
    const result = playGame(team.members, team.members, i * 1000 + g)
    wins += first ? result : 1 - result
    games++
  }
}
const rate = wins / games
console.log(`depth ${settings.depth}, tries ${settings.tries}: planner wins ${(100 * rate).toFixed(1)}% of ${games} mirror games (± ${(196 * Math.sqrt(rate * (1 - rate) / games)).toFixed(1)}), ${((Date.now() - start) / games).toFixed(0)} ms per game with one side planning`)
console.log(`refused choices: ${refused.length}`, [...new Set(refused)].slice(0, 5))

// Plays the field's teams against each other and writes shared/baseline.json:
// the win rate each top team gets from the same bot that rates a user's team.
// Usage: pnpm baseline [gamesPerPair=30]. Takes a few minutes.
import { writeFileSync } from 'node:fs'
import { field } from '../shared/field'
import { playGame } from '../shared/sim'

const GAMES = Number(process.argv[2] ?? 30)
const n = field.length
const wins = field.map(() => field.map(() => 0))
for (let i = 0; i < n; i++) {
  for (let j = i + 1; j < n; j++) {
    for (let g = 0; g < GAMES; g++) {
      // Seats alternate so neither team always moves from the same side.
      const result = g % 2 ? 1 - playGame(field[j]!.members, field[i]!.members, i * 1e6 + j * 1e3 + g) : playGame(field[i]!.members, field[j]!.members, i * 1e6 + j * 1e3 + g)
      wins[i]![j]! += result
      wins[j]![i]! += 1 - result
    }
  }
  console.log(`team ${i + 1}/${n}`)
}

/** Each team's win rate against the rest of the field. */
const rates = field.map((_, i) => wins[i]!.reduce((sum, w) => sum + w, 0) / GAMES / (n - 1))

const baseline = { gamesPerPair: GAMES, rates: rates.map(r => Math.round(r * 1000) / 1000) }
writeFileSync(new URL('../shared/baseline.json', import.meta.url), JSON.stringify(baseline) + '\n')
console.log(baseline)

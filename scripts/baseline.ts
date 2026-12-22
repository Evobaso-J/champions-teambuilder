// Plays the field's teams against each other and writes shared/baseline.json:
// the win rate each common team gets from the same bot that rates a user's team.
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

/** Win rate against the rest of the field, each opponent weighted by how often it is played. */
const rates = field.map((_, i) => {
  let total = 0
  let weight = 0
  field.forEach((opp, j) => {
    if (i === j) return
    total += opp.games * wins[i]![j]! / GAMES
    weight += opp.games
  })
  return total / weight
})

const rank = (xs: number[]) => xs.map(x => xs.filter(y => y < x).length + (xs.filter(y => y === x).length - 1) / 2)
function correlation(a: number[], b: number[]) {
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length
  const [ma, mb] = [mean(a), mean(b)]
  const cov = a.reduce((s, x, i) => s + (x - ma) * (b[i]! - mb), 0)
  return cov / Math.sqrt(a.reduce((s, x) => s + (x - ma) ** 2, 0) * b.reduce((s, x) => s + (x - mb) ** 2, 0))
}
const real = field.map(t => t.wins / t.games)

const baseline = {
  gamesPerPair: GAMES,
  rates: rates.map(r => Math.round(r * 1000) / 1000),
  /** Rank correlation between simulated and real win rates: how far the bot's verdicts agree with real results. */
  agreement: Math.round(correlation(rank(rates), rank(real)) * 100) / 100,
}
writeFileSync(new URL('../shared/baseline.json', import.meta.url), JSON.stringify(baseline) + '\n')
console.log(baseline)

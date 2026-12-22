// Measures how closely the bot's play follows real players': it plays the field's teams against
// each other, counts its choices with the same code that reads replays, and compares the rates
// with shared/playbook.json. Run with the playbook off for the damage-only baseline.
// Usage: pnpm fidelity [gamesPerPair=10]
import playbook from '../shared/playbook.json'
import { field } from '../shared/field'
import { playGame, refused, settings } from '../shared/sim'
// @ts-expect-error plain JavaScript module shared with scripts/playbook.mjs
import { addLog, rates } from './replay-stats.mjs'

const GAMES = Number(process.argv[2] ?? 10)
type Habits = { lead: number, switch: number, first: Record<string, number>, later: Record<string, number> }

function measure(usePlaybook: boolean) {
  settings.playbook = usePlaybook
  const stats = new Map()
  for (let i = 0; i < field.length; i++) {
    for (let j = i + 1; j < field.length; j++) {
      for (let g = 0; g < GAMES; g++) {
        const sets = { p1: new Map(field[i]!.members.map(m => [m.species, m.moves])), p2: new Map(field[j]!.members.map(m => [m.species, m.moves])) }
        playGame(field[i]!.members, field[j]!.members, i * 1e6 + j * 1e3 + g, log => addLog(stats, log, sets))
      }
    }
  }
  const bot: { switch: number, species: Record<string, Habits> } = rates(stats, { minGames: 20, minChances: 15 })
  // Mean absolute gap to the players' rates, over the Pokémon and moves both sides have numbers for.
  const gaps = { move: [] as number[], lead: [] as number[], switch: [] as number[] }
  const worst: [number, string][] = []
  for (const [name, mine] of Object.entries(bot.species)) {
    const theirs = (playbook.species as Record<string, Habits>)[name]
    if (!theirs) continue
    gaps.lead.push(Math.abs(mine.lead - theirs.lead))
    gaps.switch.push(Math.abs(mine.switch - theirs.switch))
    for (const bucket of ['first', 'later'] as const) {
      for (const [move, rate] of Object.entries(mine[bucket])) {
        if (theirs[bucket][move] === undefined) continue
        gaps.move.push(Math.abs(rate - theirs[bucket][move]))
        worst.push([Math.abs(rate - theirs[bucket][move]), `${name} ${bucket} ${move}: bot ${rate}, players ${theirs[bucket][move]}`])
      }
    }
  }
  const mean = (xs: number[]) => Math.round(1000 * xs.reduce((s, x) => s + x, 0) / xs.length) / 10
  return { playbook: usePlaybook, moveGap: mean(gaps.move), leadGap: mean(gaps.lead), switchGap: mean(gaps.switch), botSwitchRate: bot.switch, pairs: gaps.move.length, worst: worst.sort((a, b) => b[0] - a[0]).slice(0, 14).map(w => w[1]) }
}

for (const use of [false, true]) {
  console.log(measure(use))
}
console.log(`players switch rate ${playbook.switch}; refused choices: ${refused.length}`, [...new Set(refused)].slice(0, 6))

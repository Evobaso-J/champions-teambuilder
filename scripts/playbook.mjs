// Builds shared/playbook.json: how real players use each Pokémon, measured on public
// Pokémon Showdown replays. The simulation bot plays by these habits.
// Usage: pnpm playbook [pagesPerFormat=40]
import { writeFileSync } from 'node:fs'
import { addLog, rates } from './replay-stats.mjs'
import { FORMATS, download, readReplays } from './replays.mjs'

await download(Number(process.argv[2] ?? 40))

const stats = new Map()
let games = 0
for (const format of FORMATS) {
  for (const { log } of readReplays(format)) {
    addLog(stats, log)
    games++
  }
}

const playbook = { games, ...rates(stats) }
writeFileSync(new URL('../shared/playbook.json', import.meta.url), JSON.stringify(playbook) + '\n')
console.log(`${games} games, ${Object.keys(playbook.species).length} Pokémon, ${Object.keys(playbook.moves).length} moves, switch rate ${playbook.switch}`)
for (const name of ['Farigiraf', 'Incineroar', 'Whimsicott', 'Sneasler', 'Indeedee-F']) console.log(name, JSON.stringify(playbook.species[name]))
console.log('moves', JSON.stringify(Object.fromEntries(['Protect', 'Trick Room', 'Tailwind', 'Fake Out', 'Follow Me', 'Parting Shot', 'Helping Hand', 'Spore', 'Taunt'].map(m => [m, playbook.moves[m]]))))

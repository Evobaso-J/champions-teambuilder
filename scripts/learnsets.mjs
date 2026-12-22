// Builds shared/learnsets.json: the moves and abilities each Pokémon can have in Champions,
// asked of Pokémon Showdown's own team validator. Usage: pnpm learnsets
import { writeFileSync } from 'node:fs'
import calc from '@smogon/calc'
import { Dex, TeamValidator } from '@pkmn/sim'
import * as champions from '@pkmn/mods/champions'

const dex = Dex.mod('champions', champions)
const base = Dex.formats.get('gen9doublescustomgame')
const format = Object.assign(Object.create(Object.getPrototypeOf(base)), base, {
  id: 'championslegal', name: 'Champions legality', mod: 'champions', ruleset: ['Obtainable'], ruleTable: null,
})
const validator = new TeamValidator(format, dex)

// Only names the damage calculator also knows: the app's pickers are built from its lists.
const gen = calc.Generations.get(0)
const moves = [...gen.moves].map(m => m.name).filter(name => dex.moves.get(name).exists).sort()
const species = {}
for (const { name } of gen.species) {
  const s = dex.species.get(name)
  // A Mega fights with its base form's moves, so only base forms are listed.
  if (!s.exists || s.isMega) continue
  species[name] = {
    moves: moves.flatMap((m, i) => (validator.checkCanLearn(dex.moves.get(m), s) === null ? [i] : [])),
    abilities: [...new Set(Object.values(s.abilities))],
  }
}
// Moves are stored as indexes into `moves` to keep the file small.
writeFileSync(new URL('../shared/learnsets.json', import.meta.url), JSON.stringify({ moves, species }) + '\n')
console.log(`${Object.keys(species).length} Pokémon, ${moves.length} moves`)

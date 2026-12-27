// Downloads one sprite per Champions Pokémon from Pokémon Showdown into .sprites/,
// named by the Pokémon's id (`toID(name)`). scripts/sprite-sheet.py then joins them into one image.
// Also downloads Showdown's sheet of item icons, and where each Champions item sits on it.
// Usage: pnpm sprites
import { mkdirSync, writeFileSync } from 'node:fs'
import calc from '@smogon/calc'
import { Dex } from '@pkmn/sim'
import * as champions from '@pkmn/mods/champions'

const dex = Dex.mod('champions', champions)
const out = new URL('../.sprites/', import.meta.url)
mkdirSync(out, { recursive: true })

const missing = []
/** Each Pokémon's base form, whose sprite stands in when its own is missing. */
const names = {}
const queue = [...calc.Generations.get(0).species].map(s => s.name)
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let name = queue.pop(); name; name = queue.pop()) {
    // The pixel-art set first; the newest forms only exist in the larger "dex" set.
    let res
    for (const folder of ['gen5', 'dex']) {
      res = await fetch(`https://play.pokemonshowdown.com/sprites/${folder}/${dex.species.get(name).spriteid}.png`)
      if (res.ok) break
    }
    if (res.ok) writeFileSync(new URL(`${calc.toID(name)}.png`, out), Buffer.from(await res.arrayBuffer()))
    else missing.push(name)
    names[calc.toID(name)] = calc.toID(dex.species.get(name).baseSpecies)
  }
}))
writeFileSync(new URL('names.json', out), JSON.stringify(names))

const icons = await fetch('https://play.pokemonshowdown.com/sprites/itemicons-sheet.png')
if (!icons.ok) throw new Error(`item icons: ${icons.status}`)
writeFileSync(new URL('items.png', out), Buffer.from(await icons.arrayBuffer()))
writeFileSync(new URL('items.json', out), JSON.stringify(Object.fromEntries(
  [...calc.Generations.get(0).items].map(i => [calc.toID(i.name), dex.items.get(i.name).spritenum]))))
console.log(`missing ${missing.length}: ${missing.join(', ')}`)

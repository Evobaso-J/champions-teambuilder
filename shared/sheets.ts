// Reads the team sheets of real replays into teams the simulator can play, and scores predictions.
import { toID } from '@smogon/calc'
import { emptySp, gen, meta } from './dex'
import type { Member } from './dex'

/**
 * The team of a `|showteam|` line. Sheets hide nature and stat points: those are the ladder's most
 * common ones for the species, or neutral and empty, counted in `fallbacks`.
 */
export function readSheet(packed: string): { team: Member[], fallbacks: number } {
  let fallbacks = 0
  const team = packed.split(']').map((mon): Member => {
    const [nick = '', name = '', item = '', ability = '', moves = ''] = mon.split('|')
    // A name the calculator does not know (a cosmetic forme) is kept: the simulator may know it.
    const species: string = gen.species.get(toID(name || nick))?.name ?? (name || nick)
    const usual = meta.pokemon.find(p => p.name === species)
    if (!usual) fallbacks++
    return {
      species,
      item: gen.items.get(toID(item))?.name ?? item,
      ability: gen.abilities.get(toID(ability))?.name ?? ability,
      nature: usual?.nature ?? 'Hardy',
      moves: moves.split(',').filter(Boolean).map(m => gen.moves.get(toID(m))?.name ?? m),
      sp: usual?.spread ?? emptySp(),
    }
  })
  return { team, fallbacks }
}

/** Area under the ROC curve: how often a game that was won got a higher prediction than one that was lost. */
export function auc(rows: { real: number, prediction: number }[]): number {
  const won = rows.filter(r => r.real === 1)
  const lost = rows.filter(r => r.real === 0)
  let sum = 0
  for (const w of won) {
    for (const l of lost) sum += w.prediction > l.prediction ? 1 : w.prediction === l.prediction ? 0.5 : 0
  }
  return sum / (won.length * lost.length)
}

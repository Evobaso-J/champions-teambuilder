// The simulator set up for Champions, shared by the bot (sim.ts) and the move model (policy.ts).
// This pulls in the whole simulator: load it with a dynamic import.
import { Dex } from '@pkmn/sim'
import type { ID, ModData, Species } from '@pkmn/sim'
// @ts-expect-error the package ships these types but leaves them out of its export map
import * as champions from '@pkmn/mods/champions'
import { toID } from '@smogon/calc'
import { calcSpecies, gen } from './dex'

Dex.mod('champions' as ID, champions as unknown as ModData)

// The in-game rules that matter to a simulated game: bring 6, pick 4, level 50.
Dex.formats.extend([{
  name: 'Champions Doubles',
  mod: 'champions',
  gameType: 'doubles',
  ruleset: ['Team Preview', 'Cancel Mod', 'Picked Team Size = 4', 'Adjust Level = 50'],
} as never])
export const FORMAT = 'championsdoubles' as ID
/** The game's own data: unlike the calculator's, it knows what status moves do. */
export const dex = Dex.forFormat(FORMAT)

export const WEATHER = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand', snowscape: 'Snow' } as const
export const TERRAIN = { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' } as const
// Moves that hit a random foe (Struggle, Outrage) take no target.
export const SINGLE_TARGET = ['normal', 'any', 'adjacentFoe']

/** Forms that only differ in looks (Vivillon, Alcremie...) are the base species to the calculator. */
export function calcName(species: Species): string {
  const name = calcSpecies(species.name)
  // Outside Champions a form may differ from its base in more than looks (regional forms).
  return gen.species.get(toID(name)) || species.isNonstandard ? name : species.baseSpecies
}

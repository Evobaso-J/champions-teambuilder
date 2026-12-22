import { Generations, toID } from '@smogon/calc'
import type { StatsTable, StatID } from '@smogon/calc'
import metaJson from './meta.json'

/** Pokémon Champions is generation 0 in the damage calculator. */
export const gen = Generations.get(0)

export const STATS: StatID[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe']
/** Stat point caps enforced by Showdown's Champions validator. */
export const SP_MAX = 32
export const SP_TOTAL = 66

export interface Member {
  species: string
  item: string
  ability: string
  nature: string
  moves: string[]
  sp: StatsTable
}

export interface Share { name: string, pct: number }
export interface Threat {
  name: string
  usage: number
  sheets: number
  items: Share[]
  abilities: Share[]
  natures: Share[]
  moves: Share[]
}
export interface Meta {
  format: string
  source: string
  updated: string
  games: number
  teams: number
  pokemon: Threat[]
}
export const meta: Meta = metaJson

export const emptySp = (): StatsTable => ({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })

export const emptyMember = (species: string): Member => ({
  species,
  item: '',
  ability: gen.species.get(toID(species))?.abilities?.[0] ?? '',
  nature: 'Hardy',
  moves: [],
  sp: emptySp(),
})

const names = (list: Iterable<{ name: string }>) => [...list].map(x => x.name).sort()

/** Megas are reached through their stone, so they are not pickable on their own. */
export const SPECIES = names(gen.species).filter(n => !/-Mega(-|$)/.test(n))
export const ITEMS = names(gen.items)
export const ABILITIES = names(gen.abilities)
export const MOVES = names(gen.moves)
export const NATURES = names(gen.natures)
export const TYPES = names(gen.types).filter(t => t !== '???')

/** The forme that fights: the Mega when the Pokémon holds its own stone. */
export function battleForme(species: string, item: string): string {
  return gen.items.get(toID(item))?.megaStone?.[species as never] ?? species
}

export function typesOf(species: string): string[] {
  return [...(gen.species.get(toID(species))?.types ?? [])]
}

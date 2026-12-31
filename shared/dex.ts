import { Generations, toID } from '@smogon/calc'
import type { StatsTable, StatID } from '@smogon/calc'
import learnsets from './learnsets.json'
import metaJson from './meta.json'
import spreadsJson from './spreads.json'

/** Pokémon Champions is generation 0 in the damage calculator. */
export const gen = Generations.get(0)

/**
 * The calculator's name for a species the simulator calls differently. It has no plain Aegislash:
 * `-Both` is the forme with Blade's attack and Shield's defence.
 */
export const calcSpecies = (name: string) => (name === 'Aegislash' ? 'Aegislash-Both' : name)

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
/** A commonly used Pokémon, as Pikalytics reports it. */
export interface Threat {
  name: string
  /** Share of teams that carry it, and how often those teams win, in %. */
  usage: number
  winRate: number
  items: Share[]
  abilities: Share[]
  moves: Share[]
  /** The most common nature and stat points on the in-game ladder, and their share in %. */
  nature: string
  natureShare: number
  spread: StatsTable
  /** None for a spread the player set. */
  spreadShare?: number
}
export interface Meta {
  format: string
  source: string
  url: string
  updated: string
  /** How many of the listed top tournament teams carry two or more Mega Stones. */
  doubleMega: { teams: number, of: number }
  pokemon: Threat[]
}
export const meta: Meta = metaJson

/** A Pokémon's most common nature and Speed points, with all its points and the share of sets with that spread in %, when known. */
export interface UsualSpeed { nature: string, spe: number, sp?: StatsTable, share?: number }
/** From the meta, else from shared/spreads.json. Undefined when Pikalytics' data does not have the Pokémon. */
export function usualSpeed(species: string): UsualSpeed | undefined {
  const known = meta.pokemon.find(p => p.name === species)
  if (known) return { nature: known.nature, spe: known.spread.spe, sp: known.spread, share: known.spreadShare }
  return (spreadsJson as Record<string, UsualSpeed>)[species]
}

export const emptySp = (): StatsTable => ({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 })

const legal: Record<string, { moves: number[], abilities: string[] }> = learnsets.species

/** Moves the Pokémon can have in Champions, by Showdown's validator. Empty when the Pokémon is not covered. */
export const legalMoves = (species: string): string[] => (legal[species]?.moves ?? []).map(i => learnsets.moves[i]!)
export const legalAbilities = (species: string): string[] => legal[species]?.abilities ?? []
/** The member's moves it cannot learn. A Pokémon without data is not judged. */
export function illegalMoves(m: Pick<Member, 'species' | 'moves'>): string[] {
  const known = legalMoves(m.species)
  return known.length ? m.moves.filter(move => !known.includes(move)) : []
}

export const isMegaStone = (item: string) => !!gen.items.get(toID(item))?.megaStone

export const emptyMember = (species: string): Member => ({
  species,
  item: '',
  ability: legalAbilities(species)[0] ?? gen.species.get(toID(species))?.abilities?.[0] ?? '',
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

/** The Megas a species can become, each with the stone that makes it. */
export function megaStones(species: string): { item: string, forme: string }[] {
  return [...gen.items].flatMap((i) => {
    const forme = i.megaStone?.[species as never]
    return forme ? [{ item: i.name, forme }] : []
  })
}

export function typesOf(species: string): string[] {
  return [...(gen.species.get(toID(species))?.types ?? [])]
}

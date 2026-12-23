import teamsJson from './teams.json'
import type { Member } from './dex'

/** One of the best recent tournament teams, as Pikalytics ranks them. Players' names are left out on purpose. */
export interface Opponent { rank: number, record: string, archetypes: string, members: Member[] }

/** The ten best tournament teams of the format: the field a simulated team plays against. */
export const field: Opponent[] = teamsJson

/** Small seeded generator, so a simulation can be repeated. */
export function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Picks an opponent index, every team as often as the others. */
export const pickOpponent = (random: () => number) => Math.floor(random() * field.length)

/**
 * Games against one opponent as whole counts. A tie adds half a win, so `wins` can end in .5;
 * results saved before ties were counted have no `ties`, and at least one tie is then read off that half.
 */
export function tally({ games, wins, ties }: { games: number, wins: number, ties?: number }) {
  const tied = Math.min(games, Math.max(0, Math.round(ties ?? (wins % 1 ? 1 : 0))))
  const won = Math.min(games - tied, Math.max(0, Math.round(wins - tied / 2)))
  return { won, tied, lost: games - tied - won }
}

/** Half-width of the 95% interval of a win rate measured over `games` games, in points. */
export const margin = (rate: number, games: number) => (games ? 196 * Math.sqrt(rate * (1 - rate) / games) : 0)

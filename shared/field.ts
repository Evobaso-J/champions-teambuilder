import teamsJson from './teams.json'
import type { Member } from './dex'

/** A full team seen in public replays, with how often it appeared and how it did there. */
export interface Opponent { games: number, wins: number, members: Member[] }

/** The most common teams of the format: the field a simulated team plays against. */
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

/** Picks an opponent index, more often the teams that are played more. */
export function pickOpponent(random: () => number): number {
  let roll = random() * field.reduce((sum, t) => sum + t.games, 0)
  return field.findIndex(t => (roll -= t.games) < 0)
}

/** Half-width of the 95% interval of a win rate measured over `games` games, in points. */
export const margin = (rate: number, games: number) => (games ? 196 * Math.sqrt(rate * (1 - rate) / games) : 0)

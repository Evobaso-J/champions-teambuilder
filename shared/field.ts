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

/** Games against each opponent that are kept to watch: those where the bot erred least, see `watchable` in shared/reasons.ts. */
export const WATCHED = 10

/** One game to play: which opponent, with which luck, from which seat. `bring`: the user's four, leads first, when they are not left to the bot. `judge`: the game is played again to count its weak plays. */
export interface Job { game: number, opponent: number, seed: number, swap: boolean, bring?: number[], judge?: boolean }

/**
 * The games of a run: the opponents in turn, so each gets as many games as the others (one more
 * for the first ones when the total does not divide), and the seat swapped at every round.
 * The luck comes from a fixed seed, so the same team always gets the same games.
 */
export function schedule(total: number, teams = field.length): Job[] {
  const random = mulberry32(1)
  return Array.from({ length: total }, (_, game) => ({
    game,
    opponent: game % teams,
    seed: Math.floor(random() * 2 ** 31),
    swap: Math.floor(game / teams) % 2 === 1,
  }))
}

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

/** A doubles game needs two Pokémon on the field, and each one a move to choose: a smaller team cannot be simulated. */
export const playable = (team: Member[]) => team.length >= 2 && team.every(m => m.moves.length > 0)

/** A short fingerprint of the field: it changes when any opponent's team does, as the daily refresh can make it. */
export function fingerprint(teams: Opponent[] = field) {
  let hash = 5381
  for (const char of JSON.stringify(teams)) hash = (hash * 33 ^ char.charCodeAt(0)) >>> 0
  return hash.toString(36)
}

/** A saved result still stands when it was played by this very team against today's field. */
export const stands = (saved: { team?: string, field?: string } | null | undefined, team: Member[], key = fingerprint()) =>
  !!saved && saved.team === JSON.stringify(team) && saved.field === key

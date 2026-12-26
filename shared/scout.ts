// Which four to bring against one opponent, and which two to lead with: every lead pair is tried first,
// then every pair behind the best leads, then the best arrangements once more on fresh games.
import { mulberry32 } from './field'
import type { Job } from './field'

/** Positions in the team of six: the two that lead and the two behind them. */
export interface Arrangement { lead: number[], back: number[] }
const pairs = (list: number[]) => list.flatMap((a, i) => list.slice(i + 1).map(b => [a, b]))
const SIX = [0, 1, 2, 3, 4, 5]
// The same 90 as shared/bring.ts, which is not read here: it loads the whole simulator, and this file runs on the page.
const arrangements: Arrangement[] = pairs(SIX).flatMap(lead => pairs(SIX.filter(i => !lead.includes(i))).map(back => ({ lead, back })))

/** Games per lead pair, then per arrangement of the best leads, then per finalist. */
export const GAMES = [40, 40, 160] as const
/** Lead pairs that go on to the second round, and arrangements that go on to the last. */
export const KEPT = 3
const leads = pairs(SIX)
/** Games of the whole search, to tell the user before it starts. */
export const TOTAL = leads.length * GAMES[0] + KEPT * (arrangements.length / leads.length) * GAMES[1] + KEPT * GAMES[2]

export interface Tried extends Arrangement { games: number, wins: number }
const rate = (t: Tried) => (t.games ? t.wins / t.games : 0)
/** The `n` tried that won most. */
export const top = (tried: Tried[], n = KEPT) => [...tried].sort((a, b) => rate(b) - rate(a)).slice(0, n)

/** What a round tries: the round's number, and what the earlier rounds found. */
export function candidates(round: number, found: Tried[]): Arrangement[] {
  // First the leads alone: who waits behind them is drawn game by game.
  if (round === 0) return leads.map(lead => ({ lead, back: [] }))
  if (round === 1) return top(found).flatMap(({ lead }) => arrangements.filter(a => `${a.lead}` === `${lead}`))
  return top(found)
}

/** The games of a round: each candidate as often as the others, the seat swapped every other game. */
export function round(n: number, opponent: number, tries: Arrangement[], from = 0): Job[] {
  const random = mulberry32(1000 * (opponent + 1) + n)
  return tries.flatMap(({ lead, back }, c) => Array.from({ length: GAMES[n as 0 | 1 | 2] }, (_, g) => {
    const behind = arrangements.filter(a => `${a.lead}` === `${lead}`)
    const drawn = back.length ? back : behind[Math.floor(random() * behind.length)]!.back
    return { game: from + c * GAMES[n as 0 | 1 | 2] + g, opponent, seed: Math.floor(random() * 2 ** 31), swap: g % 2 === 1, bring: [...lead, ...drawn] }
  }))
}

// What a game's log says about how it went: how the bot's play differs from people's, and why a team loses.
import { dex } from './showdown'

export const COUNTS = ['games', 'turns', 'moves', 'attacks', 'status', 'protects', 'switches', 'cant', 'blocked', 'immune', 'failed', 'protectFailed',
  'missed', 'noTarget', 'resisted', 'superEffective', 'faints', 'faintedBeforeActing', 'switchInFainted'] as const
export type Tally = Record<typeof COUNTS[number], number>
export const blank = () => Object.fromEntries(COUNTS.map(k => [k, 0])) as Tally
const BLOCKS = /^move: (Protect|Detect|Wide Guard|Quick Guard|Spiky Shield|King's Shield|Baneful Bunker|Silk Trap|Burning Bulwark|Obstruct)/

/** Counts what happened in one game's log, a replay's or the simulator's. */
export function count(log: string[], t: Tally) {
  // Who has acted and who came in this turn, as "p1: Nick"; the action phase ends at the upkeep.
  let acted = new Set<string>()
  let cameIn = new Set<string>()
  let acting = false
  let moved = false
  let stalling = false
  const who = (ident: string) => `${ident.slice(0, 2)}${ident.slice(ident.indexOf(':'))}`
  t.games++
  for (let i = 0; i < log.length; i++) {
    const parts = log[i]!.split('|')
    const [, cmd, a = '', b = ''] = parts
    // The simulator's own logs write some lines twice after "|split|": a private view, then the public one.
    if (cmd === 'split') {
      i++
      continue
    }
    if (cmd === 'turn') {
      t.turns++
      acted = new Set()
      cameIn = new Set()
      acting = true
      moved = false
    }
    else if (cmd === 'upkeep') acting = false
    if (!acting) continue
    if (cmd === 'switch' && !moved) {
      t.switches++
      acted.add(who(a))
      cameIn.add(who(a))
    }
    else if (cmd === 'move') {
      const move = dex.moves.get(b)
      moved = true
      acted.add(who(a))
      stalling = !!move.stallingMove
      t.moves++
      t[stalling ? 'protects' : move.category === 'Status' ? 'status' : 'attacks']++
      if (parts.includes('[notarget]')) t.noTarget++
    }
    else if (cmd === 'cant') {
      t.cant++
      acted.add(who(a))
    }
    else if (cmd === '-activate' && BLOCKS.test(b)) t.blocked++
    else if (cmd === '-immune') t.immune++
    else if (cmd === '-miss') t.missed++
    else if (cmd === '-fail') t[stalling ? 'protectFailed' : 'failed']++
    else if (cmd === '-resisted') t.resisted++
    else if (cmd === '-supereffective') t.superEffective++
    else if (cmd === 'faint') {
      t.faints++
      if (!acted.has(who(a))) t.faintedBeforeActing++
      if (cameIn.has(who(a))) t.switchInFainted++
    }
  }
}

/** Choices in a log that a person would not make: a move into an immunity, one that fails, a Protect that fails, one with no target left. */
export function errors(log: string[]): number {
  const t = blank()
  count(log, t)
  return t.immune + t.failed + t.protectFailed + t.noTarget
}

/**
 * The foe behind each of the user's Pokémon knocked out in a game: its name when a hit of its did it,
 * '' otherwise (recoil, poison, weather). `seat` is the user's side.
 */
export function falls(log: string[], seat: 'p1' | 'p2'): string[] {
  const out: string[] = []
  // Whose hit each of the user's Pokémon took last.
  const hitBy = new Map<string, string>()
  let mover = ''
  for (const line of log) {
    const [, cmd, ident = '', , from] = line.split('|')
    const name = ident.slice(ident.indexOf(':') + 2)
    if (cmd === 'move') mover = ident.startsWith(seat) ? '' : name
    else if (!ident.startsWith(seat)) continue
    else if (cmd === '-damage') hitBy.set(name, from?.startsWith('[from]') ? '' : mover)
    else if (cmd === 'faint') out.push(hitBy.get(name) ?? '')
  }
  return out
}

type Count = { games: number, wins: number }
/** Two leads as one name, whichever slot each took. */
export const pair = (lead: string[]) => [...lead].sort().join(' + ')

/** What the games against one opponent have in common, summed game by game. */
export interface Pattern {
  /** Games and wins (a tie is half a win) with each of the user's Pokémon among the four brought. */
  brought: Record<string, Count>
  /** The same with each pair the user led with, and against each pair the foe led with, as `pair()` names them. */
  leads: Record<string, Count>
  foeLeads: Record<string, Count>
  /** In the lost games: the user's Pokémon knocked out, and how many of them each of the foe's took. */
  lost: number
  falls: number
  by: Record<string, number>
}
export const pattern = (): Pattern => ({ brought: {}, leads: {}, foeLeads: {}, lost: 0, falls: 0, by: {} })

/** Adds one game to the pattern: its result, the four the user's side brought (leads first), the foe's two leads, and `falls()` of its log. */
export function addGame(p: Pattern, result: number, brought: string[], foeLead: string[], fallen: string[]) {
  const add = (to: Record<string, Count>, name: string) => {
    const t = (to[name] ??= { games: 0, wins: 0 })
    t.games++
    t.wins += result
  }
  for (const mine of brought) add(p.brought, mine)
  if (brought.length > 1) add(p.leads, pair(brought.slice(0, 2)))
  if (foeLead.length > 1) add(p.foeLeads, pair(foeLead))
  if (result) return
  p.lost++
  p.falls += fallen.length
  for (const foe of fallen) if (foe) p.by[foe] = (p.by[foe] ?? 0) + 1
}

/** Six Pokémon are tried at once, so a gap counts from this many standard errors: one in twenty for all six together. */
const SURE = 2.64
/** The same for the fifteen pairs that can lead. */
export const SURE_PAIRS = 2.94

/**
 * The Pokémon the result hangs on: those the team wins clearly more or less with when they are brought
 * than when they stay behind, the heaviest loss first. `played` are the games and wins behind each pattern.
 * The gap is taken opponent by opponent and then averaged, because who is brought depends on the opponent.
 * `of` reads another count off a pattern, the leads for one, and `sure` is how many standard errors it takes.
 */
export function weights(patterns: Pattern[], played: Count[], of = (p: Pattern) => p.brought, sure = SURE) {
  const names = [...new Set(patterns.flatMap(p => Object.keys(of(p))))]
  return names.flatMap((mine) => {
    const inn = { games: 0, wins: 0 }
    const out = { games: 0, wins: 0 }
    let gap = 0
    let weight = 0
    for (const [i, p] of patterns.entries()) {
      const a = of(p)[mine] ?? { games: 0, wins: 0 }
      const b = { games: played[i]!.games - a.games, wins: played[i]!.wins - a.wins }
      inn.games += a.games
      inn.wins += a.wins
      out.games += b.games
      out.wins += b.wins
      if (!a.games || !b.games) continue
      const w = a.games * b.games / (a.games + b.games)
      gap += w * (a.wins / a.games - b.wins / b.games)
      weight += w
    }
    // A rate over n games has at most 0.25 / n of variance, which leaves the weighted gap 0.5 / √weight of standard error.
    if (!weight || Math.abs(gap / weight) < sure * 0.5 / Math.sqrt(weight)) return []
    return [{ mine, gap: gap / weight, with: { games: inn.games, rate: inn.wins / inn.games }, without: { games: out.games, rate: out.wins / out.games } }]
  }).sort((a, b) => a.gap - b.gap)
}

/** Fewer lost games than this say too little about who knocks the team out. */
const ENOUGH = 5

/** The foe that takes at least a third of the team's knock-outs in the lost games: with four foes, clearly more than its share. */
export function killer({ lost, falls, by }: Pattern) {
  const [foe, kos = 0] = Object.entries(by).sort((a, b) => b[1] - a[1])[0] ?? []
  if (foe && lost >= ENOUGH && 3 * kos >= falls) return { foe, kos, falls }
}

/** A game kept to watch, with what choosing among them needs. */
interface Kept { game: number, won: boolean, tied?: boolean, errors: number, waste?: number }
// The errors first: they are certain, while the waste is the planner's opinion.
const cleanest = (a: Kept, b: Kept) => a.errors - b.errors || (a.waste ?? 0) - (b.waste ?? 0) || a.game - b.game

/**
 * The games worth watching out of `kept`: those where the bot erred least, the lost ones first and half
 * of all, so the losses can be studied, filled with the others when a half is short. Ties count with the won.
 */
export function watchable<R extends Kept>(kept: R[], size: number): R[] {
  const lost = kept.filter(r => !r.won && !r.tied).sort(cleanest)
  const rest = kept.filter(r => r.won || r.tied).sort(cleanest)
  const half = Math.ceil(size / 2)
  const losses = Math.min(lost.length, Math.max(half, size - rest.length))
  return [...lost.slice(0, losses), ...rest.slice(0, size - losses)]
}

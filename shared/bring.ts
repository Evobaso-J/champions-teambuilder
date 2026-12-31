// Which four of their six a player brings to a game and which two lead, seeing the opponent's six:
// reading them from a replay and the features of each arrangement. scripts/bring.ts learns the weights.
// Loads the whole simulator, like policy.ts.
import { toID } from '@smogon/calc'
import { battleForme, isMegaStone } from './dex'
import type { Member } from './dex'
import { damage, speed } from './policy'
import type { Active, Team } from './policy'
import { outspeeds } from './positions'
import type { Seat } from './positions'
import type { History } from './series'
import { readSheet } from './sheets'
import type { Spread } from './sheets'
import { dex } from './showdown'

/** Positions in `six`. `shown` came out at some point, the leads included; -1 is one the sheet does not have. */
export interface Choice { six: Member[], shown: number[], lead: number[] }

/** Undefined without both team sheets. A player who showed fewer than four has unknown members. */
export function readChoices(log: string[], spreads: Record<string, Spread> = {}): Record<Seat, Choice> | undefined {
  const sheet = (seat: Seat) => log.find(l => l.startsWith(`|showteam|${seat}|`))?.split('|').slice(3).join('|')
  const [one, two] = [sheet('p1'), sheet('p2')]
  if (!one || !two) return
  const teams = { p1: readSheet(one, spreads).team, p2: readSheet(two, spreads).team }

  const entries: { slot: string, member: number }[] = []
  for (const line of log) {
    const [, cmd, who = '', details = ''] = line.split('|')
    if (cmd !== 'switch' && cmd !== 'drag' && cmd !== 'replace') continue
    const team = teams[who.slice(0, 2) as Seat]
    const species = details.split(',')[0]!
    // As in policy.ts: the sheet's forme, its Mega, else any forme of the species.
    let member = team.findIndex(m => m.species === species || battleForme(m.species, m.item) === species)
    if (member < 0) member = team.findIndex(m => m.species.split('-')[0] === species.split('-')[0])
    const slot = who.slice(0, 3)
    // shortcut: an Illusion is undone only when it breaks on the field; a Zoroark that leaves disguised
    // counts as the Pokémon it posed as, read the request data if Zoroark becomes common.
    const disguised = cmd === 'replace' ? entries.findLast(e => e.slot === slot) : undefined
    if (disguised) disguised.member = member
    else entries.push({ slot, member })
  }

  const choice = (seat: Seat): Choice => {
    const own = entries.filter(e => e.slot.startsWith(seat))
    return {
      six: teams[seat],
      shown: [...new Set(own.map(e => e.member))],
      // The first in each slot: an Eject Pack can switch one out before turn 1.
      lead: [...new Set([`${seat}a`, `${seat}b`].flatMap(slot => own.find(e => e.slot === slot)?.member ?? []))],
    }
  }
  return { p1: choice('p1'), p2: choice('p2') }
}

const onTeamSheet = (member: Member): [Active, Team] => [
  { ...member, nick: '', slot: '', base: member.species, hp: 1, status: '', boosts: {}, firstTurn: true, stalled: false, fakedOut: false, last: '', barred: [] },
  { active: [], bench: [], conditions: new Set(), megaUsed: false, fainted: 0, lostLast: false },
]

// shortcut: damage and Speed ignore weather, terrain, Intimidate and Speed items or abilities that
// the choice itself would bring about, add them if `hits` or `outspeeds` should carry more.
/** The strongest expected hit, as a fraction of full HP, capped at 1. */
const bestHit = (attacker: [Active, Team], defender: [Active, Team]) => Math.min(1, Math.max(0, ...attacker[0].moves
  .filter(m => dex.moves.get(m).category !== 'Status')
  .map(m => damage({ weather: '', terrain: '' }, attacker, defender, m))))

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** Expected damage both ways, [member][foe] as fractions of full HP, and Speeds. */
export function matchup(six: Member[], foes: Member[]) {
  const mine = six.map(onTeamSheet)
  const theirs = foes.map(onTeamSheet)
  return {
    dealt: mine.map(me => theirs.map(f => bestHit(me, f))),
    taken: mine.map(me => theirs.map(f => bestHit(f, me))),
    mySpeed: mine.map(me => speed(...me)),
    theirSpeed: theirs.map(f => speed(...f)),
  }
}
export type Matchup = ReturnType<typeof matchup>

/** One row per member of `six`, against the opponent's six. `habit` is added by whoever fits the model. */
export function features(six: Member[], foes: Member[], table = matchup(six, foes)) {
  return six.map((member, slot) => {
    const dealt = table.dealt[slot]!
    const has = (...moves: string[]) => Number(member.moves.some(m => moves.includes(toID(m))))
    const mega = isMegaStone(member.item)
    return {
      hits: mean(dealt),
      kos: dealt.filter(d => d === 1).length,
      takes: mean(table.taken[slot]!),
      outspeeds: mean(table.theirSpeed.map(s => outspeeds(table.mySpeed[slot]!, s))),
      mega: Number(mega),
      megaClash: Number(mega && six.some((m, i) => i !== slot && isMegaStone(m.item))),
      fakeOut: has('fakeout'),
      tailwind: has('tailwind'),
      trickRoom: has('trickroom'),
      redirect: has('followme', 'ragepowder'),
      intimidate: Number(member.ability === 'Intimidate'),
      slot,
    }
  })
}
export type BringFeature = keyof ReturnType<typeof features>[number]

/** Positions in the six: the two on the field first and the two waiting behind them. */
export interface Arrangement { lead: number[], back: number[] }

const pairs = (list: number[]) => list.flatMap((a, i) => list.slice(i + 1).map(b => [a, b]))
const SIX = [0, 1, 2, 3, 4, 5]
export const arrangements: Arrangement[] = pairs(SIX)
  .flatMap(lead => pairs(SIX.filter(i => !lead.includes(i))).map(back => ({ lead, back })))

/** Whether a game in which `led` led and `shown` came out could have been this arrangement. */
export const consistent = ({ lead, back }: Arrangement, led: number[], shown: number[]) =>
  led.every(i => lead.includes(i)) && shown.every(i => lead.includes(i) || back.includes(i))

export type Rates = Record<string, number>
/** How often a species led, and a pair led when both were on the six. '' is the rate across all. */
export interface LeadRates { lead: Rates, pair: Rates }
export const pairKey = (a: string, b: string) => [a, b].sort().join('+')

/** The pair's best hit on each foe minus half the foe's best hit on the pair, weighted by foe. */
function versus([a, b]: number[], { dealt, taken }: Matchup, weights: number[]) {
  const total = weights.reduce((sum, v) => sum + v, 0)
  return total && weights.reduce((sum, w, j) =>
    sum + w * (Math.max(dealt[a!]![j]!, dealt[b!]![j]!) - Math.max(taken[a!]![j]!, taken[b!]![j]!) / 2), 0) / total
}

const boosts = (name: string) => {
  const move = dex.moves.get(name)
  const raised = (move.target === 'self' ? move.boosts : move.self?.boosts) ?? {}
  return move.id === 'bellydrum' || (move.category === 'Status' && Object.values(raised).some(n => n > 0))
}
const spreads = (name: string) => {
  const { category, target } = dex.moves.get(name)
  return category !== 'Status' && (target === 'allAdjacentFoes' || target === 'allAdjacent')
}

/** What two leads are worth together. */
export function pairFeatures(six: Member[], foes: Member[], lead: number[], table: Matchup, rates: LeadRates) {
  const [one, two] = lead.map(i => six[i]!) as [Member, Member]
  const has = (member: Member, ...moves: string[]) => member.moves.some(m => moves.includes(toID(m)))
  const either = (test: (a: Member, b: Member) => boolean) => Number(test(one, two) || test(two, one))
  const rate = rates.pair[pairKey(one.species, two.species)]
  // How likely each of theirs is to be in front of the pair.
  const likely = foes.map(f => rates.lead[f.species] ?? rates.lead['']!)
  const total = likely.reduce((sum, v) => sum + v, 0)
  const fastest = Math.max(...lead.map(i => table.mySpeed[i]!))
  return {
    // Against the average pair, so that 0 is "no information".
    pairHabit: rate === undefined ? 0 : Math.log((rate + 0.01) / (rates.pair['']! + 0.01)),
    fakeOutSetup: either((a, b) => has(a, 'fakeout') && (has(b, 'tailwind', 'trickroom') || b.moves.some(boosts))),
    speedControl: either(a => has(a, 'tailwind', 'trickroom')),
    redirectSetup: either((a, b) => has(a, 'followme', 'ragepowder') && b.moves.some(boosts)),
    spreadPair: Number(one.moves.some(spreads) && two.moves.some(spreads)),
    megaLead: either(a => isMegaStone(a.item)),
    versusLeads: versus(lead, table, likely),
    outspeedsLeads: total && table.theirSpeed.reduce((sum, s, j) => sum + likely[j]! * outspeeds(fastest, s), 0) / total,
  }
}

/** Tatsugiri fights from Dondozo's mouth: a team that has both rarely brings one alone. All 0 on any other team. */
function commanderFeatures(six: Member[], brought: number[]) {
  const dondozo = six.findIndex(m => m.species === 'Dondozo')
  const commander = six.findIndex(m => m.ability === 'Commander')
  const both = dondozo >= 0 && commander >= 0
  const [body, voice] = [brought.includes(dondozo), brought.includes(commander)]
  return { dondozoAlone: Number(both && body && !voice), commanderAlone: Number(both && voice && !body) }
}

/** What `pnpm bring` writes: `lead` and `back` rate how often a species takes that place. */
export type BringRates = LeadRates & { back: Rates }
export interface BringModel { weights: Record<string, number>, rates: BringRates }

export const logRate = (from: Rates, name: string) => Math.log((from[name] ?? from['']!) + 0.01)

/** Every column of one arrangement. `rows` is `features()`, `series` is `bringSeriesFeatures()`. */
export function arrangementRow(
  six: Member[],
  foes: Member[],
  { lead, back }: Arrangement,
  table: Matchup,
  rows: ReturnType<typeof features>,
  rates: BringRates,
  series: ReturnType<typeof bringSeriesFeatures>,
): Record<string, number> {
  const habit = (from: Rates, set: number[]) => set.reduce((sum, i) => sum + logRate(from, six[i]!.species), 0)
  const summed = (role: string, set: number[]) => Object.fromEntries(Object.keys(rows[0]!).map(k =>
    [`${role} ${k}`, set.reduce((sum, i) => sum + rows[i]![k as BringFeature], 0)]))
  return {
    'lead habit': habit(rates.lead, lead),
    'back habit': habit(rates.back, back),
    ...summed('lead', lead),
    ...summed('back', back),
    ...pairFeatures(six, foes, lead, table, rates),
    ...commanderFeatures(six, [...lead, ...back]),
    ...series,
  }
}

/** The model's odds of each of `arrangements`, in a game with no earlier game in its series. */
export function odds(six: Member[], foes: Member[], { weights, rates }: BringModel): number[] {
  const table = matchup(six, foes)
  const rows = features(six, foes, table)
  const scores = arrangements.map((arrangement) => {
    const series = bringSeriesFeatures(undefined, 'p1', six, foes, arrangement, table)
    const row = arrangementRow(six, foes, arrangement, table, rows, rates, series)
    return Object.entries(weights).reduce((sum, [name, w]) => sum + w * (row[name] ?? 0), 0)
  })
  const top = Math.max(...scores)
  const exp = scores.map(s => Math.exp(s - top))
  const total = exp.reduce((sum, v) => sum + v, 0)
  return exp.map(v => v / total)
}

const baseSpecies = (member: Member) => dex.species.get(member.species).baseSpecies

/** What the game before says about an arrangement. All 0 in game 1 or when that game is not cached. */
export function bringSeriesFeatures(
  history: History | undefined,
  seat: Seat,
  six: Member[],
  foes: Member[],
  { lead, back }: Arrangement,
  table: Matchup,
) {
  const previous = history?.earlier.find(g => g.number === history.number - 1)?.shown
  const mine = previous?.[history!.players[seat]]
  const theirs = previous?.[history!.players[seat === 'p1' ? 'p2' : 'p1']]
  const led = (i: number) => !!mine?.leads.includes(baseSpecies(six[i]!))
  const brought = (i: number) => !!mine?.brought.includes(baseSpecies(six[i]!))
  const lost = Number(!!theirs?.won)
  const ledBefore = lead.filter(led).length
  const broughtBefore = [...lead, ...back].filter(brought).length
  return {
    ledBefore,
    ledBeforeLost: ledBefore * lost,
    broughtBefore,
    broughtBeforeLost: broughtBefore * lost,
    sameLeadPair: Number(ledBefore === 2),
    versusLastLeads: versus(lead, table, foes.map(f => Number(!!theirs?.leads.includes(baseSpecies(f))))),
  }
}

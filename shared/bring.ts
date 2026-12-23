// Which four of their six a player brings to a game and which two lead, seeing the opponent's six:
// reading them from a replay and the features of each Pokémon. scripts/bring.ts learns the weights.
// Loads the whole simulator, like policy.ts.
import { toID } from '@smogon/calc'
import { battleForme, isMegaStone } from './dex'
import type { Member } from './dex'
import { damage, speed } from './policy'
import type { Active, Team } from './policy'
import { outspeeds } from './positions'
import type { Seat } from './positions'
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
  { ...member, nick: '', slot: '', base: member.species, hp: 1, status: '', boosts: {}, firstTurn: true, stalled: false },
  { active: [], bench: [], conditions: new Set(), megaUsed: false },
]

// shortcut: damage and Speed ignore weather, terrain, Intimidate and Speed items or abilities that
// the choice itself would bring about, add them if `hits` or `outspeeds` should carry more.
/** The strongest expected hit, as a fraction of full HP, capped at 1. */
const bestHit = (attacker: [Active, Team], defender: [Active, Team]) => Math.min(1, Math.max(0, ...attacker[0].moves
  .filter(m => dex.moves.get(m).category !== 'Status')
  .map(m => damage({ weather: '', terrain: '' }, attacker, defender, m))))

const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length

/** One row per member of `six`, against the opponent's six. `habit` is added by whoever fits the model. */
export function features(six: Member[], foes: Member[]) {
  const theirs = foes.map(onTeamSheet)
  const theirSpeed = theirs.map(f => speed(...f))
  return six.map((member, slot) => {
    const me = onTeamSheet(member)
    const dealt = theirs.map(f => bestHit(me, f))
    const mine = speed(...me)
    const has = (...moves: string[]) => Number(member.moves.some(m => moves.includes(toID(m))))
    const mega = isMegaStone(member.item)
    return {
      hits: mean(dealt),
      kos: dealt.filter(d => d === 1).length,
      takes: mean(theirs.map(f => bestHit(f, me))),
      outspeeds: mean(theirSpeed.map(s => outspeeds(mine, s))),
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

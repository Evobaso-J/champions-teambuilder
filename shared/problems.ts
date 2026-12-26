import type { Matchup, Role, SpeedRow, TypeRow } from './analysis'
import type { Member } from './dex'
import { tally } from './field'

/** Below half the threat's HP, two of our hits do not remove it. */
export const SOLID = 50
/** Threats our best hit leaves above half HP. */
export const unanswered = (matchups: Matchup[]) => matchups.filter(m => (m.answer?.max ?? 0) < SOLID)
/** Threats that knock a member out in one blow on any damage roll. */
export const withKo = (matchups: Matchup[]) => matchups.filter(m => m.kos.length)
/** For each member, in team order, how many threats knock it out in one blow on any damage roll. */
export const koCounts = (team: Member[], matchups: Matchup[]) => team.map(m => matchups.filter(x => x.kos.includes(m.species)).length)
/** Types more members are weak to than resist, the most lopsided first. */
export const exposedTypes = (chart: TypeRow[]) =>
  chart.filter(r => r.weak > r.resist).sort((a, b) => (b.weak - b.resist) - (a.weak - a.resist) || b.weak - a.weak)
/** Threats faster than every member. */
export function fasterThreats(speeds: SpeedRow[]) {
  const top = speeds.find(r => r.mine)
  return top ? speeds.filter(r => !r.mine && r.speed > top.speed) : []
}

export interface Analysis { team: Member[], matchups: Matchup[], chart: TypeRow[], roles: Role[], speeds: SpeedRow[] }

/** One thing to fix, with the numbers its sentence needs and the screen it comes from. */
export type Problem
  = | { kind: 'noAnswer', screen: 'threats', count: number, total: number, names: string[] }
    | { kind: 'ko', screen: 'threats', count: number, total: number
      /** The threat with most knockouts, and the member most threats knock out. */
      worst: { name: string, usage: number, kos: number }, exposed: { name: string, count: number } }
    | { kind: 'type', screen: 'types', type: string, weak: number, resist: number, members: { name: string, mult: number }[] }
    | { kind: 'roles', screen: 'roles', total: number, missing: string[] }
    | { kind: 'speed', screen: 'speed', faster: { name: string, speed: number }[], fastest: { name: string, speed: number } }
    /** `opponent` is the index of the team in the simulation's field. */
    | { kind: 'winrate', screen: 'winrate', opponent: number, games: number, won: number, tied: number, lost: number }

/**
 * The worst finding of each analysis, in a fixed order.
 * `results` are the simulated games against each team of the field: without them, no win-rate problem.
 */
export function problems({ team, matchups, chart, roles, speeds }: Analysis, results: { games: number, wins: number, ties?: number }[] = []): Problem[] {
  const found: Problem[] = []
  const total = matchups.length

  const weak = unanswered(matchups)
  if (weak.length) found.push({ kind: 'noAnswer', screen: 'threats', count: weak.length, total, names: weak.map(m => m.threat.name) })

  const ko = withKo(matchups)
  if (ko.length) {
    const worst = ko.reduce((a, b) => (b.kos.length > a.kos.length ? b : a))
    const exposed = koCounts(team, ko)
      .map((count, i) => ({ name: team[i]!.species, count }))
      .reduce((a, b) => (b.count > a.count ? b : a))
    found.push({ kind: 'ko', screen: 'threats', count: ko.length, total, worst: { name: worst.threat.name, usage: worst.threat.usage, kos: worst.kos.length }, exposed })
  }

  const type = exposedTypes(chart)[0]
  if (type) {
    const members = team.map((m, i) => ({ name: m.species, mult: type.mults[i]! })).filter(m => m.mult > 1)
    found.push({ kind: 'type', screen: 'types', type: type.type, weak: type.weak, resist: type.resist, members })
  }

  const missing = roles.filter(r => !r.members.length).map(r => r.id)
  if (missing.length) found.push({ kind: 'roles', screen: 'roles', total: roles.length, missing })

  const faster = fasterThreats(speeds)
  if (faster.length) {
    const pick = ({ name, speed }: SpeedRow) => ({ name, speed })
    found.push({ kind: 'speed', screen: 'speed', faster: faster.map(pick), fastest: pick(speeds.find(r => r.mine)!) })
  }

  const worst = results
    .map((r, opponent) => ({ ...r, opponent }))
    .filter(r => r.games > 0)
    .sort((a, b) => a.wins / a.games - b.wins / b.games)[0]
  if (worst && worst.wins / worst.games < 0.5) found.push({ kind: 'winrate', screen: 'winrate', opponent: worst.opponent, games: worst.games, ...tally(worst) })

  return found
}

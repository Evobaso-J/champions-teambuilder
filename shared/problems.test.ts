import { describe, expect, it } from 'vitest'
import type { Hit, Matchup, SpeedRow, TypeRow } from './analysis'
import { emptyMember, meta } from './dex'
import { tally } from './field'
import { exposedTypes, fasterThreats, koCounts, problems, unanswered, withKo } from './problems'

const team = ['Sneasler', 'Incineroar', 'Garchomp'].map(emptyMember)
const hit = (max: number): Hit => ({ attacker: 'a', defender: 'b', move: 'm', min: max - 10, max })
const matchup = (threat: number, answer: number | null, kos: string[]): Matchup =>
  ({ threat: meta.pokemon[threat]!, answer: answer === null ? null : hit(answer), danger: null, kos, outgoing: [], incoming: [] })
const type = (name: string, mults: number[]): TypeRow =>
  ({ type: name, mults, weak: mults.filter(x => x > 1).length, resist: mults.filter(x => x < 1).length })
const speed = (name: string, mine: boolean, value: number): SpeedRow => ({ name, mine, speed: value })

/** A team with nothing to fix. */
const fine = {
  team,
  matchups: [matchup(0, 120, []), matchup(1, 50, [])],
  chart: [type('Fire', [1, 0.5, 0.5]), type('Ice', [2, 0.5, 1])],
  roles: [{ id: 'fakeOut', members: ['Sneasler'] }],
  speeds: [speed('Sneasler', true, 189), speed('Rillaboom', false, 107)],
}

describe('analysis verdicts', () => {
  it('counts a threat as unanswered below half its HP, and without any attack', () => {
    const list = [matchup(0, 49, []), matchup(1, 50, []), matchup(2, null, [])]
    expect(unanswered(list).map(m => m.threat)).toEqual([meta.pokemon[0], meta.pokemon[2]])
  })

  it('keeps the threats with a sure knockout', () => {
    expect(withKo([matchup(0, 80, []), matchup(1, 80, ['Garchomp'])])).toHaveLength(1)
  })

  it('counts for each member the threats that knock it out, in team order', () => {
    const list = [matchup(0, 80, ['Garchomp', 'Sneasler']), matchup(1, 80, ['Garchomp']), matchup(2, 80, [])]
    expect(koCounts(team, list)).toEqual([1, 0, 2])
    expect(koCounts([], list)).toEqual([])
  })

  it('lists the types with more weak than resistant members, the most lopsided first', () => {
    const chart = [type('Fire', [2, 1, 1]), type('Water', [2, 0.5, 1]), type('Ground', [2, 2, 4]), type('Fairy', [2, 2, 0.5])]
    expect(exposedTypes(chart).map(r => r.type)).toEqual(['Ground', 'Fairy', 'Fire'])
  })

  it('finds the threats faster than the whole team, ties left out', () => {
    const rows = [speed('Regieleki', false, 277), speed('Sneasler', true, 189), speed('Froslass', false, 189), speed('Garchomp', true, 169)]
    expect(fasterThreats(rows).map(r => r.name)).toEqual(['Regieleki'])
    expect(fasterThreats([speed('Regieleki', false, 277)])).toEqual([])
  })
})

describe('problems', () => {
  it('finds nothing in a sound team', () => {
    expect(problems(fine)).toEqual([])
  })

  it('reports each analysis with its numbers and its screen', () => {
    const found = problems({
      team,
      matchups: [matchup(0, 30, ['Sneasler', 'Garchomp']), matchup(1, 97, ['Garchomp']), matchup(2, 97, [])],
      chart: [type('Fire', [1, 0.5, 0.5]), type('Ground', [2, 2, 1])],
      roles: [{ id: 'fakeOut', members: ['Sneasler'] }, { id: 'field', members: [] }],
      speeds: [speed('Regieleki', false, 277), speed('Sneasler', true, 189), speed('Garchomp', true, 169), speed('Rillaboom', false, 107)],
    })
    expect(found).toEqual([
      { kind: 'noAnswer', screen: 'threats', count: 1, total: 3, names: [meta.pokemon[0]!.name] },
      { kind: 'ko', screen: 'threats', count: 2, total: 3
        , worst: { name: meta.pokemon[0]!.name, usage: meta.pokemon[0]!.usage, kos: 2 }, exposed: { name: 'Garchomp', count: 2 } },
      { kind: 'type', screen: 'types', type: 'Ground', weak: 2, resist: 0, members: [{ name: 'Sneasler', mult: 2 }, { name: 'Incineroar', mult: 2 }] },
      { kind: 'roles', screen: 'roles', total: 2, missing: ['field'] },
      { kind: 'speed', screen: 'speed', faster: [{ name: 'Regieleki', speed: 277 }], fastest: { name: 'Sneasler', speed: 189 } },
    ])
  })

  it('adds the worst opponent only when games were simulated and it wins more than it loses', () => {
    expect(problems(fine, [{ games: 0, wins: 0 }, { games: 0, wins: 0 }])).toEqual([])
    expect(problems(fine, [{ games: 4, wins: 2 }, { games: 3, wins: 3 }])).toEqual([])
    expect(problems(fine, [{ games: 4, wins: 2 }, { games: 0, wins: 0 }, { games: 4, wins: 1 }, { games: 3, wins: 0 }]))
      .toEqual([{ kind: 'winrate', screen: 'winrate', opponent: 3, games: 3, won: 0, tied: 0, lost: 3 }])
  })

  it('counts a tie as half a win and reports whole games only', () => {
    expect(problems(fine, [{ games: 3, wins: 0.5, ties: 1 }]))
      .toEqual([{ kind: 'winrate', screen: 'winrate', opponent: 0, games: 3, won: 0, tied: 1, lost: 2 }])
    // A result saved before ties were counted.
    expect(problems(fine, [{ games: 3, wins: 0.5 }])[0]).toMatchObject({ won: 0, tied: 1, lost: 2 })
    expect(tally({ games: 4, wins: 2, ties: 2 })).toEqual({ won: 1, tied: 2, lost: 1 })
    expect(tally({ games: 3, wins: 2.5 })).toEqual({ won: 2, tied: 1, lost: 0 })
    expect(tally({ games: 5, wins: 3 })).toEqual({ won: 3, tied: 0, lost: 2 })
  })

  it('reports all six kinds together', () => {
    const bad = {
      team,
      matchups: [matchup(0, 30, ['Garchomp'])],
      chart: [type('Ground', [2, 2, 1])],
      roles: [{ id: 'field', members: [] }],
      speeds: [speed('Regieleki', false, 277), speed('Sneasler', true, 189)],
    }
    expect(problems(bad, [{ games: 3, wins: 0 }]).map(p => p.kind)).toEqual(['noAnswer', 'ko', 'type', 'roles', 'speed', 'winrate'])
  })
})

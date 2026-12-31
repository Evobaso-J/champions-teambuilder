// The rule takes bring.json for bring.ts, and its fix would merge the two imports.
/* eslint-disable import/no-duplicates */
import { describe, expect, it } from 'vitest'
import { arrangements, bringSeriesFeatures, consistent, features, matchup, odds, pairFeatures, readChoices } from './bring'
import bringJson from './bring.json'
import { emptySp } from './dex'
import type { Member } from './dex'
import type { History } from './series'

const LOG = `|showteam|p1|Garchomp||LifeOrb|RoughSkin|DragonClaw|Jolly|]Whimsicott||FocusSash|Prankster|Tailwind|Timid|]Froslass||Froslassite|CursedBody|Blizzard|Timid|]Incineroar||SitrusBerry|Intimidate|FakeOut|Careful|
|showteam|p2|Snorlax||Leftovers|ThickFat|BodySlam|Careful|]Gengar||Gengarite|CursedBody|ShadowBall|Timid|]Sneasler||WhiteHerb|Unburden|GunkShot|Jolly|
|switch|p1a: Frosty|Froslass, L50|100/100
|switch|p1b: Chomp|Garchomp, L50|100/100
|switch|p2a: Lax|Snorlax, L50|100/100
|switch|p2b: Boo|Gengar, L50|100/100
|turn|1
|detailschange|p1a: Frosty|Froslass-Mega, L50
|switch|p1b: Cat|Incineroar, L50|100/100
|turn|2
|switch|p1a: Whim|Whimsicott, L50|100/100
|switch|p1a: Frosty|Froslass-Mega, L50|100/100
|win|Ann`.split('\n')

describe('readChoices', () => {
  it('reads who came out and who led, a Mega being its sheet entry', () => {
    const { p1, p2 } = readChoices(LOG)!
    expect(p1.lead).toEqual([2, 0])
    expect(p1.shown).toEqual([2, 0, 3, 1])
    expect(p2.lead).toEqual([0, 1])
    expect(p2.shown).toEqual([0, 1])
    expect(readChoices(LOG.filter(l => !l.startsWith('|showteam|p2')))).toBeUndefined()
  })
})

const mon = (species: string, moves: string[], more: Partial<Member> = {}): Member =>
  ({ species, moves, item: '', ability: '', nature: 'Hardy', sp: emptySp(), ...more })

describe('features', () => {
  it('weighs each member against the six across', () => {
    const six = [
      mon('Garchomp', ['Earthquake'], { item: 'Garchompite' }),
      mon('Incineroar', ['Fake Out', 'Flare Blitz'], { ability: 'Intimidate' }),
      mon('Froslass', ['Protect'], { item: 'Froslassite' }),
    ]
    const [chomp, cat, lass] = features(six, [mon('Heatran', ['Magma Storm']), mon('Snorlax', ['Body Slam'])])
    expect(chomp).toMatchObject({ mega: 1, megaClash: 1, fakeOut: 0, slot: 0 })
    expect(chomp!.hits).toBeGreaterThan(cat!.hits)
    // Mega Garchomp's Earthquake is four times effective on Heatran, not enough on Snorlax.
    expect(chomp!.kos).toBe(1)
    expect(cat).toMatchObject({ mega: 0, megaClash: 0, fakeOut: 1, intimidate: 1, kos: 0, slot: 1 })
    // No damaging move; faster than both.
    expect(lass).toMatchObject({ hits: 0, outspeeds: 1, megaClash: 1 })
    expect(lass!.takes).toBeGreaterThan(0)
  })
})

describe('arrangements', () => {
  it('splits a six into two leads, two behind and two left out, every way', () => {
    expect(arrangements).toHaveLength(90)
    expect(new Set(arrangements.map(a => `${a.lead} ${a.back}`)).size).toBe(90)
    for (const { lead, back } of arrangements) expect(new Set([...lead, ...back]).size).toBe(4)
  })

  it('keeps those that could have been the game shown', () => {
    const count = (shown: number[]) => arrangements.filter(a => consistent(a, [1, 0], shown)).length
    expect([count([1, 0, 4, 5]), count([1, 0, 4]), count([1, 0])]).toEqual([1, 3, 6])
  })
})

const SIX = [
  mon('Incineroar', ['Fake Out', 'Flare Blitz']),
  mon('Garchomp', ['Earthquake', 'Swords Dance'], { item: 'Garchompite' }),
  mon('Whimsicott', ['Tailwind']),
  mon('Clefable', ['Follow Me', 'Dazzling Gleam']),
]
const FOES = [mon('Heatran', ['Magma Storm']), mon('Snorlax', ['Body Slam'])]
const RATES = { lead: { '': 0.3 }, pair: { '': 0.1, 'Garchomp+Incineroar': 0.4 } }

describe('pairFeatures', () => {
  it('says what two leads do together', () => {
    const of = (lead: number[]) => pairFeatures(SIX, FOES, lead, matchup(SIX, FOES), RATES)
    expect(of([0, 1])).toMatchObject({ fakeOutSetup: 1, speedControl: 0, redirectSetup: 0, spreadPair: 0, megaLead: 1 })
    expect(of([0, 1]).pairHabit).toBeCloseTo(Math.log(0.41 / 0.11))
    expect(of([1, 3])).toMatchObject({ fakeOutSetup: 0, redirectSetup: 1, spreadPair: 1, pairHabit: 0 })
    expect(of([0, 2])).toMatchObject({ fakeOutSetup: 1, speedControl: 1, redirectSetup: 0, megaLead: 0 })
  })
})

describe('bringSeriesFeatures', () => {
  const side = (leads: string[], brought: string[], won: boolean) => ({ leads, brought, won, first: [], uses: {} })
  const history: History = {
    series: 's',
    number: 2,
    players: { p1: 'ann', p2: 'bob' },
    earlier: [{ number: 1, shown: {
      ann: side(['Incineroar', 'Garchomp'], ['Incineroar', 'Garchomp', 'Clefable'], false),
      bob: side(['Heatran'], ['Heatran'], true),
    } }],
  }
  const of = (past: History | undefined) =>
    bringSeriesFeatures(past, 'p1', SIX, FOES, { lead: [0, 1], back: [2, 3] }, matchup(SIX, FOES))

  it('counts what was led and brought the game before, and whether it lost', () => {
    expect(of(history)).toMatchObject({ ledBefore: 2, ledBeforeLost: 2, broughtBefore: 3, broughtBeforeLost: 3, sameLeadPair: 1 })
    expect(of(history).versusLastLeads).toBeGreaterThan(0)
  })

  it('is all 0 without that game', () => {
    for (const past of [undefined, { ...history, number: 1, earlier: [] }, { ...history, number: 3 }]) {
      expect(Object.values(of(past)).every(v => v === 0)).toBe(true)
    }
  })
})

describe('odds', () => {
  const six = [...SIX, mon('Froslass', ['Blizzard'], { item: 'Froslassite' }), mon('Pelipper', ['Hurricane'])]

  it('gives every arrangement a share of 1', () => {
    const p = odds(six, FOES, bringJson)
    expect(p).toHaveLength(90)
    expect(p.every(v => v > 0)).toBe(true)
    expect(p.reduce((sum, v) => sum + v, 0)).toBeCloseTo(1, 9)
  })

  it('rarely brings Dondozo without its Tatsugiri', () => {
    const team = [...SIX, mon('Dondozo', ['Wave Crash', 'Order Up']), mon('Tatsugiri', ['Muddy Water'], { ability: 'Commander' })]
    const p = odds(team, FOES, bringJson)
    const share = (test: (four: number[]) => boolean) => p.reduce((sum, v, o) => sum + (test([...arrangements[o]!.lead, ...arrangements[o]!.back]) ? v : 0), 0)
    expect(share(four => four.includes(4) && !four.includes(5))).toBeLessThan(share(four => four.includes(4) && four.includes(5)) / 3)
  })

  it('follows the weights', () => {
    const p = odds(six, FOES, { weights: { megaLead: 5 }, rates: { lead: { '': 0.3 }, back: { '': 0.3 }, pair: { '': 0.1 } } })
    // Positions 1 and 4 hold a Mega Stone.
    const mega = arrangements.map(a => a.lead.includes(1) || a.lead.includes(4))
    const withIt = p.filter((_, o) => mega[o])
    expect(Math.min(...withIt)).toBeGreaterThan(Math.max(...p.filter((_, o) => !mega[o])))
  })
})

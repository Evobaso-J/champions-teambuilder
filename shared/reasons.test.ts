import { describe, expect, it } from 'vitest'
import { field } from './field'
import { SURE_PAIRS, addGame, errors, falls, killer, pattern, watchable, weights } from './reasons'
import { playGame } from './sim'

describe('falls', () => {
  it('names the foe whose hit knocked a Pokémon out, and nobody for recoil', () => {
    const log = [
      '|turn|3',
      '|move|p2a: Sneasler|Close Combat|p1a: Kingambit',
      '|-damage|p1a: Kingambit|0 fnt',
      '|faint|p1a: Kingambit',
      '|move|p1b: Incineroar|Flare Blitz|p2a: Sneasler',
      '|-damage|p2a: Sneasler|0 fnt',
      '|-damage|p1b: Incineroar|0 fnt|[from] Recoil',
      '|faint|p2a: Sneasler',
      '|faint|p1b: Incineroar',
    ]
    expect(falls(log, 'p1')).toEqual(['Sneasler', ''])
    expect(falls(log, 'p2')).toEqual(['Incineroar'])
  })

  it('reads a simulated game: the loser lost all four', () => {
    let log: string[] = []
    const result = playGame(field[0]!.members, field[3]!.members, 5, l => (log = l))
    expect(falls(log, result ? 'p2' : 'p1')).toHaveLength(4)
    expect(errors(log)).toBeGreaterThanOrEqual(0)
  })
})

describe('weights', () => {
  /** `games` games with `mine` brought and as many without, at these win rates. */
  function played(mine: string, games: number, withRate: number, withoutRate: number) {
    const p = pattern()
    for (let i = 0; i < games; i++) addGame(p, Number(i < withRate * games), [mine, 'Gengar'], [], [])
    for (let i = 0; i < games; i++) addGame(p, Number(i < withoutRate * games), ['Gengar'], [], [])
    return { p, total: { games: 2 * games, wins: (withRate + withoutRate) * games } }
  }

  it('names a Pokémon the team clearly wins less with, and not one brought every game', () => {
    const { p, total } = played('Raichu', 200, 0.4, 0.6)
    const [w, ...rest] = weights([p], [total])
    expect(rest).toEqual([])
    expect(w).toMatchObject({ mine: 'Raichu', with: { games: 200, rate: 0.4 }, without: { games: 200, rate: 0.6 } })
    expect(w!.gap).toBeCloseTo(-0.2)
  })

  it('says nothing when the gap is within luck', () => {
    const { p, total } = played('Raichu', 20, 0.4, 0.6)
    expect(weights([p], [total])).toEqual([])
  })

  it('is not fooled by a Pokémon brought mostly against the hard opponent', () => {
    // Raichu changes nothing against either opponent, but comes mostly against the one the team loses to.
    const hard = pattern()
    const easy = pattern()
    for (let i = 0; i < 400; i++) addGame(hard, Number(i % 5 === 0), i < 360 ? ['Raichu'] : [], [], [])
    for (let i = 0; i < 400; i++) addGame(easy, Number(i % 5 !== 0), i < 40 ? ['Raichu'] : [], [], [])
    expect(weights([hard, easy], [{ games: 400, wins: 80 }, { games: 400, wins: 320 }])).toEqual([])
  })
})

describe('leads', () => {
  it('counts the pair the user led with and the pair the foe led with, whichever slot each took', () => {
    const p = pattern()
    addGame(p, 1, ['Raichu', 'Gengar', 'Heatran', 'Sneasler'], ['Urshifu', 'Rillaboom'], [])
    addGame(p, 0, ['Gengar', 'Raichu', 'Sneasler', 'Heatran'], ['Rillaboom', 'Urshifu'], [])
    expect(p.leads).toEqual({ 'Gengar + Raichu': { games: 2, wins: 1 } })
    expect(p.foeLeads).toEqual({ 'Rillaboom + Urshifu': { games: 2, wins: 1 } })
  })

  it('names a lead the team clearly wins more with', () => {
    const p = pattern()
    for (let i = 0; i < 300; i++) addGame(p, Number(i % 4 !== 0), ['Raichu', 'Gengar'], [], [])
    for (let i = 0; i < 300; i++) addGame(p, Number(i % 4 === 0), ['Heatran', 'Gengar'], [], [])
    const found = weights([p], [{ games: 600, wins: 300 }], x => x.leads, SURE_PAIRS)
    expect(found.map(w => w.mine)).toEqual(['Gengar + Heatran', 'Gengar + Raichu'])
    expect(found[1]!.gap).toBeCloseTo(0.5)
  })
})

describe('killer', () => {
  it('names the foe with a third of the knock-outs in lost games, on enough of them', () => {
    const p = pattern()
    for (let i = 0; i < 5; i++) addGame(p, 0, [], [], ['Urshifu', 'Urshifu', 'Heatran', ''])
    addGame(p, 1, [], [], ['Heatran'])
    expect(killer(p)).toEqual({ foe: 'Urshifu', kos: 10, falls: 20 })
    const few = pattern()
    addGame(few, 0, [], [], ['Urshifu'])
    expect(killer(few)).toBeUndefined()
  })
})

describe('watchable', () => {
  const game = (game: number, won: boolean, errors: number) => ({ game, won, errors, waste: 0 })
  it('keeps the games with fewest errors, lost ones first and half of all', () => {
    const kept = [game(0, true, 0), game(1, true, 1), game(2, true, 2), game(3, false, 5), game(4, false, 1), game(5, false, 3)]
    expect(watchable(kept, 4).map(r => r.game)).toEqual([4, 5, 0, 1])
  })
  it('prefers, at the same errors, the games that left less on the table', () => {
    const kept = [{ ...game(0, false, 0), waste: 9 }, { ...game(1, false, 0), waste: 2 }, { ...game(2, false, 1), waste: 0 }]
    expect(watchable(kept, 2).map(r => r.game)).toEqual([1, 0])
  })
  it('fills a short half with the other', () => {
    const kept = [game(0, true, 0), game(1, false, 4), game(2, false, 1), game(3, false, 2)]
    expect(watchable(kept, 4).map(r => r.game)).toEqual([2, 3, 1, 0])
  })
})

import { describe, expect, it } from 'vitest'
import { SP_TOTAL, emptySp, meta } from './dex'
import { auc, compare, defaultSpread, readSheet } from './sheets'

describe('readSheet', () => {
  it('reads packed names, with the ladder\'s nature and stat points when known', () => {
    const { team, fallbacks } = readSheet('Rillaboom||AssaultVest|GrassySurge|GrassyGlide,FakeOut|||M|||50|]Sparky|Pikachu|LightBall|Static|Protect|||F|||50|')
    const usual = meta.pokemon.find(p => p.name === 'Rillaboom')!
    expect(team[0]).toEqual({ species: 'Rillaboom', item: 'Assault Vest', ability: 'Grassy Surge', moves: ['Grassy Glide', 'Fake Out'], nature: usual.nature, sp: usual.spread })
    expect(team[1]).toMatchObject({ species: 'Pikachu', item: 'Light Ball', nature: 'Jolly' })
    expect(fallbacks).toBe(1)
  })
})

describe('defaultSpread', () => {
  it('follows the damaging moves and the base Speed', () => {
    // Fast and physical; slow and special; the status move does not count.
    expect(defaultSpread('Pikachu', ['Fake Out', 'Protect'])).toEqual({ nature: 'Jolly', sp: { ...emptySp(), atk: 32, spe: 32, hp: 2 } })
    expect(defaultSpread('Torkoal', ['Heat Wave', 'Protect'])).toEqual({ nature: 'Modest', sp: { ...emptySp(), spa: 32, hp: 32, def: 2 } })
    expect(Object.values(defaultSpread('Aegislash', ['Shadow Ball']).sp).reduce((a, b) => a + b)).toBe(SP_TOTAL)
  })
})

describe('compare', () => {
  it('joins on id and gives b − a', () => {
    const row = (id: string, real: number, prediction: number) => ({ id, real, prediction })
    const a = [row('1', 1, 0.4), row('2', 0, 0.6), row('only-a', 1, 1)]
    const b = [row('2', 0, 0.2), row('1', 1, 0.8)]
    const result = compare(a, b)
    expect(result.n).toBe(2)
    expect(result.a).toMatchObject({ auc: 0, accuracy: 0 })
    expect(result.b).toMatchObject({ auc: 1, accuracy: 1 })
    expect(result.b.brier).toBeCloseTo(0.04)
    // Every resample holds only rows b got right and a got wrong, so accuracy moves by exactly 1.
    expect(result.diff.accuracy).toEqual({ value: 1, ci: [1, 1] })
    expect(result.diff.brier.value).toBeCloseTo(-0.32)
  })
})

describe('auc', () => {
  it('counts a tied pair as half', () => {
    const rows = [[1, 0.8], [1, 0.5], [0, 0.5], [0, 0.2]].map(([real, prediction]) => ({ real: real!, prediction: prediction! }))
    // Four won/lost pairs: three ranked right and one tie.
    expect(auc(rows)).toBe(0.875)
  })
})

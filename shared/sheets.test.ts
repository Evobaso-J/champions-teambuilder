import { describe, expect, it } from 'vitest'
import { SP_TOTAL, emptySp, meta } from './dex'
import { auc, compare, defaultSpread, edge, parseSpread, readSheet, roleNature } from './sheets'
import { mulberry32 } from './field'

describe('readSheet', () => {
  const usual = meta.pokemon.find(p => p.name === 'Rillaboom')!
  const packed = 'Rillaboom||AssaultVest|GrassySurge|GrassyGlide,FakeOut|||M|||50|]Sparky|Pikachu|LightBall|Static|Protect|||F|||50|'

  it('reads packed names, with the ladder\'s nature and stat points from the meta', () => {
    const { team } = readSheet(packed, { Rillaboom: { nature: 'Bold', sp: emptySp() } })
    expect(team[0]).toEqual({ species: 'Rillaboom', item: 'Assault Vest', ability: 'Grassy Surge', moves: ['Grassy Glide', 'Fake Out'], nature: usual.nature, sp: usual.spread })
  })

  it('takes a species outside the meta from the spreads record', () => {
    const spread = { nature: 'Jolly', sp: { ...emptySp(), atk: 32, spe: 32, hp: 2 } }
    const { team, roleNatures, roleSpreads } = readSheet(packed, { Pikachu: spread })
    expect(team[1]).toMatchObject({ species: 'Pikachu', item: 'Light Ball', ...spread })
    expect({ roleNatures, roleSpreads }).toEqual({ roleNatures: 0, roleSpreads: 0 })
  })

  it('picks the nature by role when Pikalytics gives only the stat points', () => {
    const sp = { ...emptySp(), atk: 32, spe: 32, hp: 2 }
    const { team, roleNatures, roleSpreads } = readSheet(packed, { Pikachu: { nature: '', sp } })
    expect(team[1]).toMatchObject({ nature: 'Jolly', sp })
    expect({ roleNatures, roleSpreads }).toEqual({ roleNatures: 1, roleSpreads: 0 })
  })

  it('gives a species Pikalytics says nothing about a nature and stat points by role', () => {
    const { team, roleNatures, roleSpreads } = readSheet(packed)
    expect(team[1]).toMatchObject(defaultSpread('Pikachu', ['Protect']))
    expect({ roleNatures, roleSpreads }).toEqual({ roleNatures: 0, roleSpreads: 1 })
  })
})

describe('roleNature', () => {
  const nature = (species: string, moves: string[], points: Partial<ReturnType<typeof emptySp>>) =>
    roleNature(species, moves, { ...emptySp(), ...points })

  it('raises the most invested stat and lowers the unused attack', () => {
    expect(nature('Torkoal', ['Heat Wave'], { hp: 32, def: 32, spa: 2 })).toBe('Bold')
    // Speed wins a tie with the attack, the attack wins one with a defence.
    expect(nature('Pikachu', ['Fake Out'], { atk: 32, spe: 32 })).toBe('Jolly')
    expect(nature('Pikachu', ['Fake Out'], { atk: 32, def: 32 })).toBe('Adamant')
  })

  it('takes the lower base attack when the moves do not say', () => {
    expect(nature('Gengar', ['Protect'], { def: 32 })).toBe('Bold')
  })

  it('does not lower the stat it raises', () => {
    expect(nature('Pikachu', ['Fake Out'], { spa: 32 })).toBe('Modest')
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

describe('parseSpread', () => {
  it('reads the ladder line, preferred over the FAQ one', () => {
    const page = '**Top on ladder**: Adamant nature (86.3%), 32 HP / 32 Atk / 2 SpD SP spread (18.0%)\n'
      + 'features a **** nature with an EV spread of `2/32/0/0/0/32`.'
    expect(parseSpread(page)).toEqual({ nature: 'Adamant', sp: { ...emptySp(), hp: 32, atk: 32, spd: 2 }, ladder: true })
  })

  it('reads the FAQ line, whose nature can be empty', () => {
    const page = 'The top build for Pikachu features a **** nature with an EV spread of `2/32/0/0/0/32`. This configuration accounts for 18.4% of competitive builds.'
    expect(parseSpread(page)).toEqual({ nature: '', sp: { ...emptySp(), hp: 2, atk: 32, spe: 32 }, ladder: false })
  })

  it('gives nothing for a page with neither', () => {
    expect(parseSpread('# Pikachu')).toBeNull()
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

describe('edge', () => {
  it('finds the whole edge of a true simulator once the luck of few games is taken out', () => {
    const random = mulberry32(3)
    const rows = Array.from({ length: 20000 }, (_, i) => {
      const chance = [0.3, 0.5, 0.7][i % 3]!
      const wins = Array.from({ length: 10 }, () => Number(random() < chance)).reduce((a, b) => a + b, 0)
      return { real: Number(random() < chance), prediction: wins / 10 }
    })
    const { raw, clean, luck } = edge(rows, 10)
    expect(raw).toBeGreaterThan(0.45)
    expect(raw).toBeLessThan(0.65)
    expect(clean).toBeGreaterThan(0.9)
    expect(clean).toBeLessThan(1.1)
    expect(luck).toBeGreaterThan(0.35)
    expect(luck).toBeLessThan(0.55)
  })
})

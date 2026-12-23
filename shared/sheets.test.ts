import { describe, expect, it } from 'vitest'
import { emptySp, meta } from './dex'
import { auc, readSheet } from './sheets'

describe('readSheet', () => {
  it('reads packed names, with the ladder\'s nature and stat points when known', () => {
    const { team, fallbacks } = readSheet('Rillaboom||AssaultVest|GrassySurge|GrassyGlide,FakeOut|||M|||50|]Sparky|Pikachu|LightBall|Static|Protect|||F|||50|')
    const usual = meta.pokemon.find(p => p.name === 'Rillaboom')!
    expect(team[0]).toEqual({ species: 'Rillaboom', item: 'Assault Vest', ability: 'Grassy Surge', moves: ['Grassy Glide', 'Fake Out'], nature: usual.nature, sp: usual.spread })
    expect(team[1]).toMatchObject({ species: 'Pikachu', item: 'Light Ball', nature: 'Hardy', sp: emptySp() })
    expect(fallbacks).toBe(1)
  })
})

describe('auc', () => {
  it('counts a tied pair as half', () => {
    const rows = [[1, 0.8], [1, 0.5], [0, 0.5], [0, 0.2]].map(([real, prediction]) => ({ real: real!, prediction: prediction! }))
    // Four won/lost pairs: three ranked right and one tie.
    expect(auc(rows)).toBe(0.875)
  })
})

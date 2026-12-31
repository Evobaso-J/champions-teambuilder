import { describe, expect, it } from 'vitest'
import { matchups, modifiedSpeed, pickedSpeed, roles, speeds, statsOf, typeChart } from './analysis'
import { advicePrompt } from './advice'
import { battleForme, emptyMember, illegalMoves, legalAbilities, legalMoves, meta, usualSpeed } from './dex'
import { parseTeam } from './team'

const PASTE = `Torkoal @ Choice Specs
Ability: Drought
EVs: 32 HP / 32 SpA
Quiet Nature
- Eruption
- Heat Wave
- Earth Power
- Solar Beam

Nick (Tatsugiri-Droopy) (M) @ Tatsugirinite
Ability: Commander
EVs: 252 SpA / 4 SpD / 252 Spe
Timid Nature
- Muddy Water
- Draco Meteor
- Protect
- Baton Pass

Missingno @ Leftovers
- Splash`

describe('parseTeam', () => {
  const { members, unknown } = parseTeam(PASTE)

  it('reads species, item, ability, nature, moves and stat points', () => {
    expect(members[0]).toMatchObject({
      species: 'Torkoal', item: 'Choice Specs', ability: 'Drought', nature: 'Quiet',
      moves: ['Eruption', 'Heat Wave', 'Earth Power', 'Solar Beam'],
      sp: { hp: 32, atk: 0, def: 0, spa: 32, spd: 0, spe: 0 },
    })
  })

  it('takes the species from a nicknamed line and converts classic EVs', () => {
    expect(members[1]).toMatchObject({ species: 'Tatsugiri-Droopy', sp: { spa: 32, spd: 1, spe: 32 } })
  })

  it('reports names Champions does not have', () => {
    expect(members).toHaveLength(2)
    expect(unknown).toEqual(['Missingno'])
  })
})

describe('analysis', () => {
  const { members } = parseTeam(PASTE)
  const torkoal = members[0]!

  it('uses the Champions stat formula', () => {
    // base 70 HP + 32 + 75, base 85 SpA: floor(1.1 * (85 + 32 + 20))
    expect(statsOf(torkoal)).toMatchObject({ hp: 177, spa: 150 })
  })

  it('fights as the Mega when holding its stone', () => {
    expect(battleForme('Tatsugiri-Droopy', 'Tatsugirinite')).toBe('Tatsugiri-Droopy-Mega')
    expect(battleForme('Torkoal', 'Tatsugirinite')).toBe('Torkoal')
  })

  it('counts weaknesses and ability immunities', () => {
    const chart = typeChart([torkoal, { ...torkoal, species: 'Rotom-Heat', ability: 'Levitate' }])
    expect(chart.find(r => r.type === 'Water')).toMatchObject({ mults: [2, 2], weak: 2 })
    expect(chart.find(r => r.type === 'Ground')?.mults).toEqual([2, 0])
  })

  it('finds roles from moves and abilities', () => {
    const found = Object.fromEntries(roles(members).map(r => [r.id, r.members]))
    expect(found.spread).toEqual(['Torkoal', 'Tatsugiri-Droopy'])
    expect(found.protect).toEqual(['Tatsugiri-Droopy'])
    expect(found.field).toEqual(['Torkoal'])
    expect(found.fakeOut).toEqual([])
  })

  it('rates every threat in both directions', () => {
    const threats = meta.pokemon.slice(0, 10)
    const result = matchups(members, threats)
    expect(result).toHaveLength(10)
    for (const m of result) {
      expect(m.answer?.max).toBeGreaterThan(0)
      expect(m.danger?.max).toBeGreaterThan(0)
      expect(m.danger?.attacker).toBe(m.threat.name)
    }
    // Sun-boosted Specs Eruption is the hardest hit of this pair.
    expect(result.some(m => m.answer?.move === 'Eruption')).toBe(true)
  })

  it('knows which moves and abilities a Pokémon can have', () => {
    expect(legalMoves('Blaziken')).toContain('Protect')
    expect(legalMoves('Blaziken')).not.toContain('Fake Out')
    expect(legalMoves('Incineroar')).toContain('Fake Out')
    expect(legalAbilities('Blaziken')).toEqual(['Blaze', 'Speed Boost'])
    expect(illegalMoves({ species: 'Blaziken', moves: ['Fake Out', 'Protect'] })).toEqual(['Fake Out'])
    expect(illegalMoves(torkoal)).toEqual([])
  })

  it('gives the advice prompt the legal moves, illegal ones and the Mega facts', () => {
    const prompt = advicePrompt([{ ...torkoal, species: 'Blaziken', moves: ['Fake Out'] }])
    expect(prompt).toContain('- Blaziken: ')
    expect(prompt).toContain('Blaziken non può imparare Fake Out')
    expect(prompt).toMatch(/MEGA: \d+ dei \d+ migliori team/)
    expect(prompt).toContain('POKÉMON DEL META')
  })

  it('sorts speeds, with threats at their most common build', () => {
    const rows = speeds(members, meta.pokemon.slice(0, 5))
    expect(rows.map(r => r.speed)).toEqual([...rows.map(r => r.speed)].sort((a, b) => b - a))
    // Rillaboom: base 85 Speed, and the ladder's top spread puts 2 points there with a neutral nature.
    expect(rows.find(r => r.name === 'Rillaboom')?.speed).toBe(85 + meta.pokemon.find(p => p.name === 'Rillaboom')!.spread.spe + 20)
  })

  it('lists the formes behind a speed: the Mega of a held stone, the Megas a threat uses', () => {
    const mine = parseTeam('Gengar @ Gengarite\nTimid Nature\nEVs: 32 Spe').members
    const raichu = meta.pokemon.find(p => p.name === 'Raichu')!
    const rows = speeds([...mine, ...parseTeam('Charizard').members], [raichu])
    expect(rows.find(r => r.name === 'Gengar')).toMatchObject({ forme: 'Gengar-Mega', speed: 200, nature: 'Timid', sp: { spe: 32, hp: 0 } })
    expect(rows.find(r => r.name === 'Gengar')!.forms.map(f => [f.forme, f.speed])).toEqual([['Gengar', 178], ['Gengar-Mega', 200]])
    // No stone, no Mega: the set decides.
    expect(rows.find(r => r.name === 'Charizard')!.forms).toHaveLength(1)
    const threat = rows.find(r => !r.mine)!
    expect(threat.share).toBe(raichu.spreadShare)
    expect(threat.forms.map(f => f.forme)).toEqual(['Raichu', 'Raichu-Mega-X', 'Raichu-Mega-Y'])
  })

  it('offers both Megas of a species that has two, whichever stone is held or listed', () => {
    const formes = (row?: { forms: { forme: string }[] }) => row!.forms.map(f => f.forme)
    const both = ['Garchomp', 'Garchomp-Mega', 'Garchomp-Mega-Z']
    const [mine] = speeds(parseTeam('Garchomp @ Garchompite Z\nJolly Nature').members, [])
    expect(mine!.forme).toBe('Garchomp-Mega-Z')
    expect(formes(mine)).toEqual(both)
    const garchomp = { ...meta.pokemon.find(p => p.name === 'Garchomp')!, items: [{ name: 'Garchompite Z', pct: 33 }] }
    const [threat] = speeds([], [garchomp])
    expect(formes(threat)).toEqual(both)
    expect(threat!.forms.map(f => f.pct)).toEqual([undefined, undefined, 33])
    // A picked Pokémon has its Megas to try even without a stone.
    expect(formes(pickedSpeed(emptyMember('Garchomp')))).toEqual(both)
  })

  it('knows the usual speed of Pokémon in and out of the meta, and says when it does not', () => {
    const top = meta.pokemon[0]!
    expect(usualSpeed(top.name)).toEqual({ nature: top.nature, spe: top.spread.spe, sp: top.spread, share: top.spreadShare })
    expect(usualSpeed('Aerodactyl')).toMatchObject({ nature: 'Jolly', spe: 32 })
    expect(usualSpeed('Missingno')).toBeUndefined()
  })

  it('applies stages, then Tailwind, rounding down', () => {
    expect(modifiedSpeed(169, 0, false)).toBe(169)
    expect(modifiedSpeed(169, 1, false)).toBe(253)
    expect(modifiedSpeed(169, -1, false)).toBe(112)
    expect(modifiedSpeed(169, -1, true)).toBe(224)
    expect(modifiedSpeed(100, 6, false)).toBe(400)
    expect(modifiedSpeed(100, -6, false)).toBe(25)
  })
})

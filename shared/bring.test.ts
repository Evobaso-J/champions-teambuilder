import { describe, expect, it } from 'vitest'
import { features, readChoices } from './bring'
import { emptySp } from './dex'
import type { Member } from './dex'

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

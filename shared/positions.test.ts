import { describe, expect, it } from 'vitest'
import { noFeatures, readPositions, vector } from './positions'

const LOG = `|player|p1|Ann|1|
|player|p2|Bob|2|
|switch|p1a: Chomp|Garchomp, L50, M|100/100
|switch|p1b: Whim|Whimsicott, L50, F|100/100
|switch|p2a: Cat|Incineroar, L50, M|100/100
|switch|p2b: Lax|Snorlax, L50, M|100/100
|turn|1
|-sidestart|p1: Ann|move: Tailwind
|-boost|p1a: Chomp|atk|2
|-damage|p2a: Cat|40/100 brn
|turn|2
|switch|p2a: Torkoal|Torkoal, L50, M|100/100
|-fieldstart|move: Trick Room
|-damage|p2b: Lax|0 fnt
|faint|p2b: Lax
|turn|3
|win|Ann`.split('\n')

describe('readPositions', () => {
  it('counts both sides at the start of each turn', () => {
    const { winner, turns } = readPositions(LOG)!
    expect(winner).toBe('p1')
    expect(turns).toHaveLength(3)
    expect(turns[1]!.p1).toEqual({ ...noFeatures(), alive: 4, hp: 4, offence: 2, tailwind: 1, first: 4, onField: 2, activeHp: 2, bestHp: 1, matchup: 1 })
    expect(turns[1]!.p2).toEqual({ ...noFeatures(), alive: 4, hp: 3.4, brnPhysical: 1, onField: 2, activeHp: 1.4, bestHp: 1, matchup: 1 })
    // Snorlax fainted, the burnt Incineroar is on the bench; Trick Room helps the slower side.
    // Torkoal's Fire is super effective on Whimsicott and resisted by Garchomp.
    expect(turns[2]!.p2).toEqual({ ...noFeatures(), alive: 3, hp: 2.4, brnPhysical: 1, trickRoom: 1, first: 2, onField: 1, activeHp: 1, bestHp: 1, matchup: 1, resisted: 1 })
    expect(vector(turns[2]!.p2)).toContain(-1)
  })

  it('counts the pairs that move first, and burns by attacking side', () => {
    // Base Speed: Garchomp 102, Gengar 110, Dragonite 80, Incineroar 60.
    const { turns } = readPositions(`|player|p1|Ann|1|
|player|p2|Bob|2|
|switch|p1a: Chomp|Garchomp, L50|100/100
|switch|p1b: Gar|Gengar, L50|100/100
|switch|p2a: Nite|Dragonite, L50|100/100
|switch|p2b: Cat|Incineroar, L50|100/100
|turn|1
|-sidestart|p2: Bob|move: Tailwind
|-status|p1a: Chomp|brn
|-status|p1b: Gar|brn
|turn|2
|-fieldstart|move: Trick Room
|turn|3
|-sideend|p2: Bob|move: Tailwind
|-fieldend|move: Trick Room
|-status|p1b: Gar|par
|-unboost|p2a: Nite|spe|1
|-boost|p2b: Cat|spe|2
|turn|4
|win|Ann`.split('\n'))!
    // Tailwind: 160 and 120 against 102 and 110. Trick Room: the other way round.
    // Last: 102 and 55 (paralysed) against 53.3 and 120.
    expect(turns.map(t => [t.p1.first, t.p2.first])).toEqual([[4, 0], [0, 4], [4, 0], [2, 2]])
    expect(turns[1]!.p1).toMatchObject({ brnPhysical: 1, brn: 1 })
  })

  it('counts a Speed tie as half', () => {
    const { turns } = readPositions(`|player|p1|Ann|1|
|player|p2|Bob|2|
|switch|p1a: Chomp|Garchomp, L50|100/100
|switch|p2a: Chomp|Garchomp, L50|100/100
|turn|1
|win|Ann`.split('\n'))!
    expect(turns[0]!.p1.first).toBe(0.5)
  })

  it('skips a game nobody won', () => {
    expect(readPositions(LOG.slice(0, -1))).toBeUndefined()
  })
})

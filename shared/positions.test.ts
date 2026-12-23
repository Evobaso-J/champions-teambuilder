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
    expect(turns[1]!.p1).toEqual({ ...noFeatures(), alive: 4, hp: 4, offence: 2, tailwind: 1 })
    expect(turns[1]!.p2).toEqual({ ...noFeatures(), alive: 4, hp: 3.4, brn: 1 })
    // Snorlax fainted, the burnt Incineroar is on the bench; Trick Room helps the slower side.
    expect(turns[2]!.p2).toEqual({ ...noFeatures(), alive: 3, hp: 2.4, brn: 1, trickRoom: 1 })
    expect(vector(turns[2]!.p2)).toContain(-1)
  })

  it('skips a game nobody won', () => {
    expect(readPositions(LOG.slice(0, -1))).toBeUndefined()
  })
})

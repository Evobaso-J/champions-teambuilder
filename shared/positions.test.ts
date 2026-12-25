import { describe, expect, it } from 'vitest'
import type { Member } from './dex'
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

const member = (species: string, ability: string, moves: string[] = [], item = ''): Member =>
  ({ species, ability, moves, item, nature: 'Hardy', sp: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 } })

/** A game between Ann's and Bob's first two, from the lines after the leads; `teams` stand in for `|showteam|`. */
function read(lines: string, p1: Member[], p2: Member[]) {
  const leads = [p1, p2].flatMap((team, i) => team.slice(0, 2).map((m, k) => `|switch|p${i + 1}${'ab'[k]}: ${m.species}|${m.species}, L50|100/100`))
  return readPositions(['|player|p1|Ann|1|', '|player|p2|Bob|2|', ...leads, ...lines.split('\n'), '|win|Ann'], { p1, p2 })!.turns
}

const VENUSAUR = member('Venusaur', 'Chlorophyll', ['Giga Drain', 'Protect'], 'Sitrus Berry')
const TORKOAL = member('Torkoal', 'Drought', ['Heat Wave'])
const PELIPPER = member('Pelipper', 'Drizzle', ['Hurricane', 'Weather Ball', 'Hydro Pump'])
const INCINEROAR = member('Incineroar', 'Intimidate', ['Fake Out', 'Flare Blitz'])
const CHARIZARD = member('Charizard', 'Blaze', ['Heat Wave'], 'Charizardite Y')

describe('readPositions', () => {
  it('counts what the weather and the terrain do for the Pokémon on the field', () => {
    const turns = read(`|turn|1
|-weather|SunnyDay
|-fieldstart|move: Grassy Terrain
|turn|2
|-weather|SunnyDay|[upkeep]
|-weather|RainDance
|-fieldstart|move: Psychic Terrain
|turn|3
|-weather|none
|-fieldend|move: Psychic Terrain
|turn|4`, [VENUSAUR, TORKOAL], [PELIPPER, INCINEROAR])
    const field = ({ weatherSpeed, weatherPower, weatherDamp, terrainPower }: ReturnType<typeof noFeatures>) =>
      [weatherSpeed, weatherPower, weatherDamp, terrainPower]
    expect(turns.map(t => field(t.p1))).toEqual([[0, 0, 0, 0], [1, 1, 0, 1], [0, 0, 1, 0], [0, 0, 0, 0]])
    // Pelipper is off the ground and has no Grass move anyway; its Water move is weakened by the sun.
    expect(turns.map(t => field(t.p2))).toEqual([[0, 0, 0, 0], [0, 1, 1, 0], [0, 1, 1, 0], [0, 0, 0, 0]])
    // Chlorophyll in sun: Venusaur's 80 base Speed counts as 160, past Garchomp's 102.
    const race = read(`|turn|1
|-weather|SunnyDay
|turn|2`, [VENUSAUR], [member('Garchomp', 'Rough Skin')])
    expect(race.map(t => t.p1.first)).toEqual([0, 1])
  })

  it('counts the turns Tailwind and Trick Room have left', () => {
    const turns = read(`|turn|1
|-sidestart|p1: Ann|move: Tailwind
|-fieldstart|move: Trick Room
|turn|2
|turn|3
|turn|4
|turn|5
|-sideend|p1: Ann|move: Tailwind
|turn|6
|-fieldend|move: Trick Room
|turn|7`, [VENUSAUR, INCINEROAR], [PELIPPER, TORKOAL])
    expect(turns.map(t => t.p1.tailwindTurns)).toEqual([0, 3, 2, 1, 0, 0, 0])
    // Bob's are the slower two.
    expect(turns.map(t => t.p2.trickRoomTurns)).toEqual([0, 4, 3, 2, 1, 0, 0])
    expect(turns.map(t => t.p1.trickRoomTurns)).toEqual([0, 0, 0, 0, 0, 0, 0])
  })

  it('follows items and the Mega Evolution still to come', () => {
    const turns = read(`|turn|1
|-enditem|p1a: Venusaur|Sitrus Berry|[eat]
|turn|2
|-item|p1a: Venusaur|Choice Specs|[from] move: Trick
|turn|3
|detailschange|p1b: Charizard|Charizard-Mega-Y, L50
|-mega|p1b: Charizard|Charizard|Charizardite Y
|turn|4`, [VENUSAUR, CHARIZARD], [PELIPPER, INCINEROAR])
    // Two revealed and two hidden.
    expect(turns.map(t => t.p1.items)).toEqual([4, 3, 4, 4])
    expect(turns.map(t => t.p1.megaLeft)).toEqual([1, 1, 1, 0])
    expect(turns[0]!.p2).toMatchObject({ items: 2, megaLeft: 0 })
    // A stone on the sheet may still be among the hidden ones.
    const hidden = read('|turn|1', [VENUSAUR, TORKOAL, CHARIZARD], [PELIPPER, INCINEROAR])
    expect(hidden[0]!.p1.megaLeft).toBe(1)
  })

  it('counts each volatile status until it ends or its Pokémon leaves', () => {
    const turns = read(`|turn|1
|-start|p1a: Venusaur|move: Taunt
|-start|p1a: Venusaur|Encore
|-start|p1a: Venusaur|confusion
|-start|p1b: Torkoal|move: Leech Seed
|-start|p1b: Torkoal|Substitute
|turn|2
|-end|p1a: Venusaur|move: Taunt
|-end|p1a: Venusaur|Encore
|-end|p1a: Venusaur|confusion
|switch|p1b: Charizard|Charizard, L50|100/100
|turn|3
|-start|p1b: Charizard|Substitute
|-end|p1b: Charizard|Substitute
|switch|p1b: Torkoal|Torkoal, L50|100/100
|turn|4`, [VENUSAUR, TORKOAL, CHARIZARD], [PELIPPER, INCINEROAR])
    expect(turns.map(({ p1 }) => [p1.taunt, p1.encore, p1.confusion, p1.leechSeed, p1.substitute]))
      .toEqual([[0, 0, 0, 0, 0], [1, 1, 1, 1, 1], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]])
  })

  it('counts Fake Out until its Pokémon moves, and a stalling move for one turn', () => {
    const turns = read(`|turn|1
|-singleturn|p1a: Venusaur|Protect
|cant|p2b: Incineroar|flinch
|turn|2
|turn|3
|switch|p2b: Torkoal|Torkoal, L50|100/100
|turn|4
|switch|p2b: Incineroar|Incineroar, L50|100/100
|turn|5
|move|p2b: Incineroar|Flare Blitz|p1a: Venusaur
|turn|6`, [VENUSAUR, TORKOAL], [PELIPPER, INCINEROAR, TORKOAL])
    expect(turns.map(t => t.p2.fakeOut)).toEqual([1, 0, 0, 0, 1, 0])
    expect(turns.map(t => t.p1.stalled)).toEqual([0, 1, 0, 0, 0, 0])
  })

  it('counts both sides at the start of each turn', () => {
    const { winner, turns } = readPositions(LOG)!
    expect(winner).toBe('p1')
    expect(turns).toHaveLength(3)
    expect(turns[1]!.p1).toEqual({ ...noFeatures(), alive: 4, hp: 4, offence: 2, tailwind: 1, tailwindTurns: 3, first: 4, onField: 2, activeHp: 2, bestHp: 1, matchup: 1 })
    expect(turns[1]!.p2).toEqual({ ...noFeatures(), alive: 4, hp: 3.4, brnPhysical: 1, onField: 2, activeHp: 1.4, bestHp: 1, matchup: 1 })
    // Snorlax fainted, the burnt Incineroar is on the bench; Trick Room helps the slower side.
    // Torkoal's Fire is super effective on Whimsicott and resisted by Garchomp.
    expect(turns[2]!.p2).toEqual({ ...noFeatures(), alive: 3, hp: 2.4, brnPhysical: 1, trickRoom: 1, trickRoomTurns: 4, first: 2, onField: 1, activeHp: 1, bestHp: 1, matchup: 1, resisted: 1 })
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

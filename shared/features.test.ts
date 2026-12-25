// The judge's features are defined twice, for the live simulator (sim.ts) and for a replay log
// (positions.ts): play some games and check that both say the same.
import { describe, expect, it } from 'vitest'
import { field } from './field'
import { FEATURES, readPositions, walk } from './positions'
import type { Feature, Features, Seat } from './positions'
import * as sim from './sim'
import { parseTeam } from './team'

/** Seen by both definitions alike at every turn. */
const EXACT: Feature[] = ['weatherSpeed', 'weatherPower', 'weatherDamp', 'terrainPower', 'tailwindTurns', 'trickRoomTurns',
  'taunt', 'encore', 'confusion', 'leechSeed', 'substitute', 'fakeOut', 'stalled']
/** The log cannot know these while a side still has Pokémon it has not shown. */
const HIDDEN: Feature[] = ['items', 'megaLeft']

// No field team has Trick Room, and the bot rarely gets the other effects going with them.
const ODD = parseTeam(`Farigiraf @ Sitrus Berry
Ability: Armor Tail
EVs: 32 HP / 32 SpA
Quiet Nature
- Trick Room
- Psychic
- Hyper Voice
- Protect

Whimsicott @ Focus Sash
Ability: Prankster
EVs: 32 HP / 32 Spe
Timid Nature
- Leech Seed
- Substitute
- Taunt
- Encore

Sableye @ Leftovers
Ability: Prankster
EVs: 32 HP / 32 SpD
Calm Nature
- Confuse Ray
- Taunt
- Fake Out
- Rain Dance

Pelipper @ Sitrus Berry
Ability: Drizzle
EVs: 32 HP / 32 SpA
Modest Nature
- Hurricane
- Weather Ball
- Tailwind
- Wide Guard`).members

describe('judge features', () => {
  it('reads from a log what the simulator sees', { timeout: 120_000 }, () => {
    const before = sim.settings.plan
    sim.settings.plan = { p1: 'none', p2: 'none' }
    const teams = [...field.map(o => o.members), ODD]
    const seen = new Set<Feature>()
    const wrong: Partial<Record<Feature, number>> = {}
    const early: Partial<Record<Feature, number>> = {}
    let positions = 0
    let hiddenPositions = 0
    let otherSide = 0
    try {
      for (let game = 0; game < 120; game++) {
        // Every other game has the odd team on one side.
        const a = game % 2 ? ODD : teams[game % teams.length]!
        const b = teams[(game * 3 + 1) % teams.length]!
        const live: Record<Seat, Features>[] = []
        let log: string[] = []
        sim.playGame(a, b, game + 1, l => (log = l), (battle) => {
          const [p1, p2] = battle.sides
          live.push({ p1: sim.features(battle, p1!), p2: sim.features(battle, p2!) })
        })
        const read = readPositions(log, { p1: a, p2: b })
        // A tie has no winner to train on.
        if (!read) continue
        const revealed: boolean[] = []
        walk(log, ([, cmd], { sides }) => {
          if (cmd === 'turn') revealed.push(sides.p1.mons.size === 4 && sides.p2.mons.size === 4)
        })
        expect(read.turns).toHaveLength(live.length)
        for (const [turn, sides] of live.entries()) {
          for (const seat of ['p1', 'p2'] as const) {
            positions++
            if (!revealed[turn]) hiddenPositions++
            // Which team Trick Room helps is the older `trickRoom` feature, and there the two differ: the
            // simulator averages the Speed stat of the four, the log the base Speed of those shown. Where
            // they name different teams, only the turns left can be compared.
            const sameSide = sides[seat].trickRoom === read.turns[turn]![seat].trickRoom
            otherSide += Number(!sameSide)
            // Turns left, whoever they were counted for; 0 when a definition finds both teams as fast.
            const left = [sides, read.turns[turn]!].map(x => x.p1.trickRoomTurns + x.p2.trickRoomTurns)
            if (left[0] && left[1]) expect(left[0]).toBe(left[1])
            for (const k of [...EXACT, ...HIDDEN]) {
              if (k === 'trickRoomTurns' && !sameSide) continue
              const [mine, theirs] = [sides[seat][k], read.turns[turn]![seat][k]]
              if (mine) seen.add(k)
              if (mine === theirs) continue
              const tally = HIDDEN.includes(k) && !revealed[turn] ? early : wrong
              tally[k] = (tally[k] ?? 0) + 1
              if (tally === wrong && wrong[k]! <= 3) console.log(`${k}: game ${game} turn ${turn + 1} ${seat}, simulator ${mine}, log ${theirs}`)
            }
          }
        }
      }
    }
    finally {
      sim.settings.plan = before
    }
    console.log(`${positions} positions, ${hiddenPositions} with hidden Pokémon; occurred: ${[...seen].join(' ')}`)
    console.log(`never occurred: ${[...EXACT, ...HIDDEN].filter(k => !seen.has(k)).join(' ') || 'none'}`)
    console.log(`trickRoom names another team on ${otherSide} of ${positions} positions`)
    for (const k of HIDDEN) console.log(`${k} agrees on ${hiddenPositions - (early[k] ?? 0)} of ${hiddenPositions} positions with hidden Pokémon`)
    expect(FEATURES).toEqual(expect.arrayContaining([...EXACT, ...HIDDEN]))
    expect(wrong).toEqual({})
    expect([...EXACT, ...HIDDEN].filter(k => !seen.has(k))).toEqual([])
  })
})

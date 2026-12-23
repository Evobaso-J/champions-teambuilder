import { describe, expect, it } from 'vitest'
import { field } from './field'
import { readReplay, showdownReplay } from './replay'
import * as sim from './sim'
import { parseTeam } from './team'

const { playGame, playable } = sim

const STRONG = parseTeam(`Sneasler @ White Herb
Ability: Unburden
EVs: 32 Atk / 32 Spe
Jolly Nature
- Close Combat
- Dire Claw
- Fake Out
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
EVs: 32 HP / 32 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Darkest Lariat

Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 32 Atk / 32 Spe
Jolly Nature
- Stomping Tantrum
- Dragon Claw
- Rock Slide

Basculegion @ Focus Sash
Ability: Adaptability
EVs: 32 Atk / 32 Spe
Adamant Nature
- Wave Crash
- Aqua Jet
- Last Respects
- Protect`).members

// The same Pokémon with no stat points and only their weakest attack.
const WEAK = STRONG.map(m => ({ ...m, item: '', sp: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, moves: ['Fake Out'] }))

// The default planner takes seconds per game: these tests use the quick one unless they say otherwise.
const quick = () => Object.assign(sim.settings, { plan: { p1: 'few', p2: 'few' }, tries: 1 })
quick()

describe('playGame', () => {
  it('is repeatable for a seed', { timeout: 60_000 }, () => {
    const results = [1, 2, 3, 4, 5].map(seed => playGame(STRONG, STRONG, seed))
    expect([1, 2, 3, 4, 5].map(seed => playGame(STRONG, STRONG, seed))).toEqual(results)
    expect(results.every(r => r === 0 || r === 1 || r === 0.5)).toBe(true)
  })

  it('is fair to both seats in a mirror match', () => {
    let wins = 0
    for (let seed = 0; seed < 100; seed++) wins += playGame(STRONG, STRONG, seed)
    expect(wins / 100).toBeGreaterThan(0.34)
    expect(wins / 100).toBeLessThan(0.66)
  }, 180_000)

  it('makes the stronger team win', () => {
    let wins = 0
    for (let seed = 0; seed < 20; seed++) wins += playGame(STRONG, WEAK, seed)
    expect(wins).toBeGreaterThanOrEqual(19)
  }, 180_000)

  it('gives the simulator only choices it accepts, across the common teams', () => {
    for (let i = 0; i < field.length; i++) playGame(field[i]!.members, field[(i + 7) % field.length]!.members, i)
    expect(sim.refused).toEqual([])
  }, 180_000)

  it('wins more when it looks ahead than when it does not, with the same team', () => {
    let wins = 0
    for (let seed = 0; seed < 30; seed++) {
      const first = seed % 2 === 0
      sim.settings.plan = first ? { p1: 'few', p2: 'none' } : { p1: 'none', p2: 'few' }
      const result = playGame(STRONG, STRONG, seed)
      wins += first ? result : 1 - result
    }
    quick()
    // More than half of 30: a small sample, so the bar is "better than even". `pnpm duel` measures the real margin.
    expect(wins).toBeGreaterThan(15)
  }, 180_000)

  it('can try every move without a choice the simulator refuses', () => {
    Object.assign(sim.settings, { plan: { p1: 'all', p2: 'all' }, tries: 3 })
    for (let i = 0; i < 3; i++) playGame(field[i]!.members, field[i + 5]!.members, i)
    quick()
    expect(sim.refused).toEqual([])
  }, 180_000)

  it('can be read back as a replay from either seat', () => {
    let log: string[] = []
    const result = playGame(STRONG, WEAK, 3, lines => (log = lines))
    const events = readReplay(log, 'p1')
    expect(events.find(e => e.kind === 'turn')).toMatchObject({ what: '1' })
    // Four Pokémon lead between the two sides, each logged once although the simulator writes the line twice.
    expect(events.slice(0, events.findIndex(e => e.kind === 'turn')).filter(e => e.kind === 'switch')).toHaveLength(4)
    expect(events.some(e => e.kind === 'move' && e.mine && e.target)).toBe(true)
    // Only the real game is in the log: turns count up one by one, and at most eight Pokémon faint.
    const turns = events.filter(e => e.kind === 'turn').map(e => Number(e.what))
    expect(turns).toEqual(turns.map((_, i) => i + 1))
    expect(events.filter(e => e.kind === 'faint').length).toBeLessThanOrEqual(8)
    expect(events.at(-1)).toEqual({ kind: 'win', mine: result === 1 })
    expect(readReplay(log, 'p2').at(-1)).toEqual({ kind: 'win', mine: result !== 1 })
  })

  it('exports a game as a Showdown replay file', () => {
    let log: string[] = []
    const result = playGame(STRONG, WEAK, 3, lines => (log = lines))
    const html = showdownReplay(log, 'p2', 'Tu', 'Avversario')
    const data = /class="battle-log-data">([\s\S]*?)<\/script>/.exec(html)![1]!.replaceAll('\\/', '/').split('\n')
    // The public view only: no split markers, and each switch once.
    expect(data.some(l => l.startsWith('|split|'))).toBe(false)
    expect(data.filter(l => l.startsWith('|switch|')).length).toBe(log.filter(l => l.startsWith('|switch|')).length / 2)
    // Seat p2 is the user, so p1 is the opponent, and the winner carries the right name.
    expect(data).toContain('|player|p1|Avversario||')
    expect(data).toContain('|player|p2|Tu||')
    expect(data.at(-1)).toBe(`|win|${result === 1 ? 'Avversario' : 'Tu'}`)
    expect(html).toContain('replay-embed.js')
  })

  it('shows what a move did, not only that it was used', () => {
    const log = [
      '|turn|1',
      '|move|p1a: Regidrago|Protect|p1a: Regidrago',
      '|-singleturn|p1a: Regidrago|Protect',
      '|move|p2b: Sneasler|Close Combat|p1a: Regidrago',
      '|-activate|p1a: Regidrago|move: Protect',
      '|move|p2a: Incineroar|Flare Blitz|p1b: Gengar',
      '|-crit|p1b: Gengar',
      '|split|p1',
      '|-damage|p1b: Gengar|58/137',
      '|-damage|p1b: Gengar|42/100',
      '|-unboost|p1a: Regidrago|atk|1|[from] ability: Intimidate',
      '|-status|p2b: Sneasler|brn',
      '|-miss|p2a: Incineroar|p1b: Gengar',
      '|-start|p2a: Incineroar|Throat Chop|[silent]',
    ]
    expect(readReplay(log, 'p1').map(({ kind, who, what, hp, n, by }) => ({ kind, who, what, hp, n, by }))).toEqual([
      { kind: 'turn', what: '1' },
      { kind: 'move', who: 'Regidrago', what: 'Protect' },
      { kind: 'protect', who: 'Regidrago', what: 'Protect' },
      { kind: 'move', who: 'Sneasler', what: 'Close Combat' },
      { kind: 'blocked', who: 'Regidrago', what: 'Protect' },
      { kind: 'move', who: 'Incineroar', what: 'Flare Blitz' },
      { kind: 'crit', who: 'Gengar' },
      { kind: 'damage', who: 'Gengar', hp: 42 },
      { kind: 'unboost', who: 'Regidrago', what: 'atk', n: 1, by: 'Intimidate' },
      { kind: 'status', who: 'Sneasler', what: 'brn' },
      { kind: 'miss', who: 'Incineroar' },
    ])
  })

  it('needs a move on every member', () => {
    expect(playable(STRONG)).toBe(true)
    expect(playable([{ ...STRONG[0]!, moves: [] }])).toBe(false)
    expect(playable([])).toBe(false)
  })
})

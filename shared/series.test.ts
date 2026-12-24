import { describe, expect, it } from 'vitest'
import { emptySp } from './dex'
import type { Active, Position } from './policy'
import { groupSeries, histories, seriesFeatures } from './series'

const heading = (n: number, room: string) => `|uhtml|bestof|<h2><strong>Game ${n}</strong> of <a href="/game-bestof3-x-${room}">a best-of-3</a></h2>`
const bare = (winner: string) => ['|player|p1|Ann|1|', '|player|p2|Bob|2|', '|showteam|p1|A', '|showteam|p2|B', '|turn|1', `|win|${winner}`]
const replay = (id: string, uploadtime: number, log: string[]) => ({ id, players: ['Ann', 'Bob'], uploadtime, log })

describe('groupSeries', () => {
  it('follows the heading, whatever the upload order', () => {
    const { placed } = groupSeries([
      replay('b', 20, [heading(2, '1')]),
      replay('c', 30, [heading(1, '2')]),
      replay('a', 10, [heading(1, '1')]),
    ])
    expect(placed.map(p => [p.replay.id, p.series, p.number])).toEqual([
      ['a', 'game-bestof3-x-1', 1], ['b', 'game-bestof3-x-1', 2], ['c', 'game-bestof3-x-2', 1],
    ])
  })

  it('without one, starts a new series after two wins or a long gap, and leaves out games without sheets', () => {
    const { placed, unplaced } = groupSeries([
      replay('a', 0, bare('Ann')), replay('b', 100, bare('Ann')), replay('c', 200, bare('Bob')),
      replay('d', 9000, bare('Bob')), replay('e', 9100, ['|turn|1']),
    ])
    expect(placed.map(p => [p.replay.id, p.series, p.number])).toEqual([['a', 'a', 1], ['b', 'a', 2], ['c', 'c', 1], ['d', 'd', 1]])
    expect(unplaced.map(r => r.id)).toEqual(['e'])
  })
})

const ONE = `${heading(1, '1')}
|player|p1|Ann|1|
|player|p2|Bob|2|
|switch|p1a: Chomp|Garchomp, L50|100/100
|switch|p1b: Whim|Whimsicott, L50|100/100
|switch|p2a: Cat|Incineroar, L50|100/100
|switch|p2b: Lax|Snorlax, L50|100/100
|turn|1
|move|p2a: Cat|Fake Out|p1b: Whim
|move|p1a: Chomp|Protect|p1a: Chomp
|move|p2b: Lax|Protect|p2b: Lax
|cant|p1b: Whim|flinch
|turn|2
|-mega|p1a: Chomp|Garchomp|Garchompite
|move|p1a: Chomp|Dragon Claw|p2a: Cat
|move|p1b: Whim|Tailwind|p1b: Whim
|win|Bob`.split('\n')
// The players swap seats in game 2.
const TWO = `${heading(2, '1')}
|player|p1|Bob|2|
|player|p2|Ann|1|
|win|Ann`.split('\n')

describe('series history', () => {
  const history = histories(groupSeries([replay('1', 0, ONE), replay('2', 1, TWO)]).placed).get('2')!
  const mon = (species: string, more: Partial<Active> = {}): Active => ({
    species, base: species, nick: species, slot: '', item: '', ability: '', nature: 'Hardy', sp: emptySp(), moves: [],
    hp: 1, status: '', boosts: {}, firstTurn: true, stalled: false, fakedOut: false, last: '', barred: [], ...more,
  })
  const chomp = mon('Garchomp')
  const [cat, lax] = [mon('Incineroar'), mon('Snorlax')]
  const team = (...active: Active[]) => ({ active, bench: [], conditions: new Set<string>(), megaUsed: false, fainted: 0, lostLast: false })
  const position: Position = { turn: 1, own: team(chomp), foe: team(cat, lax), weather: '', terrain: '', trickRoom: false }
  const fired = (move: string, target?: Active) =>
    Object.fromEntries(Object.entries(seriesFeatures(history, 'p2', position, chomp, { move, target })).filter(([, v]) => v !== 0))

  it('keeps what each side showed', () => {
    expect(history.earlier[0]!.shown.ann).toEqual({
      brought: ['Garchomp', 'Whimsicott'],
      leads: ['Garchomp', 'Whimsicott'],
      first: [{ species: 'Garchomp', move: 'protect', target: undefined }],
      uses: { Garchomp: { protect: 1, dragonclaw: 1 }, Whimsicott: { tailwind: 1 } },
      megaTurn: 2,
      won: false,
    })
    expect(history.earlier[0]!.shown.bob!.won).toBe(true)
  })

  it('rates options against it', () => {
    expect(fired('Protect')).toEqual({ repeatFirst: 1, repeatFirstLost: 1, usedBefore: 0.5, foeFakedOutFirst: 1 })
    expect(fired('Dragon Claw', lax)).toEqual({ usedBefore: 0.5, foeProtectedFirst: 1 })
    expect(fired('Dragon Claw', cat)).toEqual({ usedBefore: 0.5 })
  })
})

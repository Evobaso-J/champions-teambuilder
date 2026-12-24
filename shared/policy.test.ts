import { describe, expect, it } from 'vitest'
import { features, moveOptions, pairFeatures, readDecisions, switchFeatures } from './policy'
import type { Active, Position, Team } from './policy'
import { emptySp } from './dex'

const LOG = `|player|p1|Ann|1|
|player|p2|Bob|2|
|showteam|p1|Garchomp||LifeOrb|RoughSkin|DragonClaw,RockSlide,Protect,SwordsDance|Jolly|]Whimsicott||FocusSash|Prankster|Tailwind,Moonblast,Encore,Protect|Timid|
|showteam|p2|Incineroar||SitrusBerry|Intimidate|FakeOut,FlareBlitz,PartingShot,Protect|Careful|]Snorlax||Leftovers|ThickFat|BodySlam,Curse,Rest,Protect|Careful|]Gengar||FocusSash|CursedBody|ShadowBall,SludgeBomb,Protect,WillOWisp|Timid|
|switch|p1a: Chomp|Garchomp, L50|100/100
|switch|p1b: Whim|Whimsicott, L50|100/100
|switch|p2a: Cat|Incineroar, L50|100/100
|switch|p2b: Lax|Snorlax, L50|100/100
|turn|1
|move|p2a: Cat|Fake Out|p1b: Whim
|cant|p1b: Whim|flinch
|move|p1a: Chomp|Rock Slide|p2a: Cat|[spread] p2a,p2b
|move|p2b: Lax|Protect||[from] ability: Dancer
|turn|2
|switch|p2b: Boo|Gengar, L50|100/100
|move|p1a: Chomp|Dragon Claw|p2b: Boo
|move|p1b: Whim|Protect|p1b: Whim
|turn|3
|win|Ann`.split('\n')

describe('readDecisions', () => {
  it('reads targets by slot and spread moves, and leaves out what nobody chose', () => {
    const { decisions, skipped } = readDecisions(LOG)!
    const picks = decisions.map(d => [d.actor.species, d.options[d.picked]!.move, d.options[d.picked]!.target?.species])
    expect(picks).toEqual([
      ['Incineroar', 'Fake Out', 'Whimsicott'],
      ['Garchomp', 'Rock Slide', undefined],
      ['Garchomp', 'Dragon Claw', 'Snorlax'],
      ['Whimsicott', 'Protect', undefined],
    ])
    // Dragon Claw hit the Gengar that came in, but was aimed at Snorlax's slot.
    // Snorlax's Dancer line, then turn 2 without Incineroar or Snorlax moving, then nobody on turn 3.
    expect(skipped).toEqual({ 'cant': 1, '[from]': 1, 'switched out': 1, 'no move line': 5 })
    expect(decisions[2]!.actor.firstTurn).toBe(false)
    // Dragon Claw at two foes, Rock Slide, Protect, Swords Dance.
    expect(decisions[1]!.options).toHaveLength(5)
  })

  it('skips a game without sheets or a winner', () => {
    expect(readDecisions(LOG.slice(0, -1))).toBeUndefined()
    expect(readDecisions(LOG.filter(l => !l.startsWith('|showteam|p2')))).toBeUndefined()
  })
})

// Cat leaves of its own accord, Whim goes with U-turn, Lax is replaced after fainting.
const SWITCHES = `|player|p1|Ann|1|
|player|p2|Bob|2|
|showteam|p1|Garchomp||LifeOrb|RoughSkin|DragonClaw,Protect|Jolly|]Whimsicott||FocusSash|Prankster|UTurn,Protect|Timid|]Gengar||FocusSash|CursedBody|ShadowBall,Protect|Timid|
|showteam|p2|Incineroar||SitrusBerry|Intimidate|FakeOut,Protect|Careful|]Snorlax||Leftovers|ThickFat|BodySlam,Protect|Careful|]Gengar||FocusSash|CursedBody|ShadowBall,Protect|Timid|]Pikachu||LightBall|Static|Protect|Timid|
|switch|p1a: Chomp|Garchomp, L50|100/100
|switch|p1b: Whim|Whimsicott, L50|100/100
|switch|p2a: Cat|Incineroar, L50|100/100
|switch|p2b: Lax|Snorlax, L50|100/100
|turn|1
|switch|p2a: Boo|Gengar, L50|100/100
|move|p1b: Whim|U-turn|p2b: Lax
|switch|p1b: Spook|Gengar, L50|100/100|[from] U-turn
|move|p1a: Chomp|Dragon Claw|p2b: Lax
|faint|p2b: Lax
|switch|p2b: Cat|Incineroar, L50|100/100
|turn|2
|win|Ann`.split('\n')

describe('readDecisions with switches', () => {
  it('counts only a voluntary switch as a choice to switch', () => {
    const { decisions, switches } = readDecisions(SWITCHES, {}, true)!
    const picks = decisions.map((d) => {
      const { move, switchTo } = d.options[d.picked]!
      return [d.actor.species, switchTo ? `to ${switchTo.species}` : move]
    })
    expect(picks).toEqual([['Incineroar', 'to Gengar'], ['Whimsicott', 'U-turn'], ['Garchomp', 'Dragon Claw']])
    expect(switches).toEqual({ 'voluntary': 1, 'by a move': 1, 'replacement after a faint': 1 })
    // Brought: Gengar, seen later. Pikachu never shows.
    expect(decisions[0]!.options.flatMap(o => o.switchTo?.species ?? [])).toEqual(['Gengar'])
    expect(readDecisions(SWITCHES)!.decisions.flatMap(d => d.options.filter(o => o.switchTo))).toEqual([])
  })
})

const mon = (species: string, moves: string[], more: Partial<Active> = {}): Active => ({
  species, base: species, nick: species, slot: '', item: '', ability: '', nature: 'Hardy', sp: emptySp(), moves,
  hp: 1, status: '', boosts: {}, firstTurn: false, stalled: false, fakedOut: false, last: '', barred: [], ...more,
})
const team = (...active: Active[]): Team => ({ active, bench: [], conditions: new Set(), megaUsed: false, fainted: 0, lostLast: false })
const at = (own: Team, foe: Team, more: Partial<Position> = {}): Position => ({ own, foe, turn: 1, weather: '', terrain: '', trickRoom: false, ...more })
/** The features that fire, for the option of `move` aimed at the first foe. */
function fired(position: Position, move: string) {
  const actor = position.own.active[0]!
  const option = moveOptions(position, actor).find(o => o.move === move)!
  return Object.fromEntries(Object.entries(features(position, actor, option, {})).filter(([k, v]) => k !== 'habit' && v !== 0))
}

describe('features', () => {
  it('rates a knock-out on a hurt, slower foe', () => {
    const position = at(team(mon('Garchomp', ['Dragon Claw'])), team(mon('Snorlax', [], { hp: 0.1 })))
    expect(fired(position, 'Dragon Claw')).toEqual({ dmg: expect.any(Number), ko: 1, targetHurt: 0.9, outspeeds: 1 })
  })

  it('knows when Protect is called for', () => {
    const position = at(
      team(mon('Whimsicott', ['Protect'], { hp: 0.05, stalled: true })),
      team(mon('Incineroar', ['Flare Blitz'])),
    )
    expect(fired(position, 'Protect')).toEqual({ priority: 1, protect: 1, protectDanger: 1, protectThreatened: 1, protectAgain: 1, protectAgainThreatened: 1 })
  })

  it('tells useful speed control, set-up and healing from wasted ones', () => {
    const slow = team(mon('Snorlax', ['Trick Room', 'Swords Dance', 'Recover'], { hp: 0.5, boosts: { atk: 2 } }))
    const fast = team(mon('Garchomp', []))
    // One Pokémon a side on turn 1.
    const lone = { statusAlone: 1, statusOneFoe: 1, statusTurn1: 1 }
    expect(fired(at(slow, fast), 'Trick Room')).toEqual({ ...lone, trickRoomGood: 1 })
    expect(fired(at(slow, fast, { trickRoom: true }), 'Trick Room')).toEqual({ ...lone, trickRoomBad: 1 })
    expect(fired(at(slow, fast), 'Swords Dance')).toEqual({ ...lone, setupDone: 1 })
    expect(fired(at(slow, fast), 'Recover')).toEqual({ ...lone, heal: 0.5 })
  })

  it('counts a spread move over both foes, and a status move on a statused one', () => {
    const position = at(
      team(mon('Garchomp', ['Rock Slide', 'Will-O-Wisp'])),
      team(mon('Incineroar', [], { status: 'par' }), mon('Snorlax', [])),
    )
    expect(fired(position, 'Rock Slide')).toEqual({ dmg: expect.any(Number), spread: 1 })
    expect(fired(position, 'Will-O-Wisp')).toEqual({ status: 1, statusOnStatused: 1, statusAlone: 1, statusTurn1: 1 })
  })
})

describe('features of status moves', () => {
  it('knows when Helping Hand turns a partner\'s hit into a knock-out', () => {
    const own = team(mon('Whimsicott', ['Helping Hand']), mon('Garchomp', ['Rock Slide']))
    const foe = (hp: number) => team(mon('Snorlax', [], { hp }))
    const hit = features(at(own, foe(1)), own.active[1]!, { move: 'Rock Slide' }, {}).dmg
    expect(fired(at(own, foe(hit * 1.2)), 'Helping Hand')).toMatchObject({ helpingHand: 1, helpingHandKo: 1, helpingHandSpread: 1 })
    expect(fired(at(own, foe(1)), 'Helping Hand')).not.toHaveProperty('helpingHandKo')
  })

  it('knows what Encore would hold its target to', () => {
    const own = team(mon('Whimsicott', ['Encore']))
    const against = (last: string) => fired(at(own, team(mon('Snorlax', [], { last }))), 'Encore')
    expect(against('protect')).toMatchObject({ encoreStatus: 1 })
    expect(against('')).toMatchObject({ encoreFresh: 1 })
    expect(against('bodyslam')).not.toHaveProperty('encoreStatus')
  })

  it('knows a screen that is already up', () => {
    const own = team(mon('Snorlax', ['Reflect']))
    const foe = team(mon('Garchomp', ['Dragon Claw']))
    expect(fired(at(own, foe), 'Reflect')).toMatchObject({ screenMatch: 1 })
    own.conditions.add('reflect')
    expect(fired(at(own, foe), 'Reflect')).toMatchObject({ screenUp: 1 })
  })

  it('counts Fake Out against Quick Guard only on the first turn out', () => {
    const own = team(mon('Hitmontop', ['Quick Guard']))
    const against = (firstTurn: boolean) => fired(at(own, team(mon('Incineroar', ['Fake Out'], { firstTurn }))), 'Quick Guard')
    expect(against(true)).toMatchObject({ quickGuard: 1 })
    expect(against(false)).not.toHaveProperty('quickGuard')
  })
})

/** The pair features that fire when the two partners pick these moves, each at the foe of that index. */
function together(position: Position, ...picks: [string, number?][]) {
  const [a, b] = picks.map(([move, foe = 0], i) => {
    const actor = position.own.active[i]!
    const option = moveOptions(position, actor).find(o => o.move === move && o.target === (o.target && position.foe.active[foe]))!
    return { option, x: features(position, actor, option, {}) }
  })
  return Object.entries(pairFeatures(a!, b!)).filter(([, v]) => v !== 0).map(([k]) => k)
}

describe('pairFeatures', () => {
  it('tells doubling into a foe from splitting two knock-outs', () => {
    const position = at(
      team(mon('Garchomp', ['Dragon Claw']), mon('Incineroar', ['Flare Blitz'])),
      team(mon('Snorlax', [], { slot: 'a', hp: 0.05 }), mon('Gengar', [], { slot: 'b', hp: 0.05 })),
    )
    expect(together(position, ['Dragon Claw', 0], ['Flare Blitz', 0])).toEqual(['sameTarget', 'overkill'])
    expect(together(position, ['Dragon Claw', 0], ['Flare Blitz', 1])).toEqual(['splitKo'])
  })

  it('knows what covers what', () => {
    const position = at(
      team(mon('Incineroar', ['Fake Out', 'Protect'], { firstTurn: true }), mon('Garchomp', ['Swords Dance', 'Protect', 'Earthquake'])),
      team(mon('Snorlax', [], { slot: 'a' })),
    )
    expect(together(position, ['Fake Out'], ['Swords Dance'])).toEqual(['fakeOutCover'])
    expect(together(position, ['Protect'], ['Protect'])).toEqual(['bothProtect'])
    expect(together(position, ['Protect'], ['Earthquake'])).toEqual(['protectAndHit'])
    expect(together(position, ['Fake Out'], ['Earthquake'])).toEqual(['spreadIntoPartner'])
  })
})

describe('switchFeatures', () => {
  it('rates leaving a threatened, weakened Pokémon for a safer one', () => {
    const position = at(
      team(mon('Garchomp', ['Dragon Claw'], { hp: 0.1, boosts: { atk: -1 }, firstTurn: true })),
      team(mon('Sylveon', ['Moonblast'])),
    )
    const option = { move: '', switchTo: mon('Corviknight', ['Iron Head']) }
    const got = switchFeatures(position, position.own.active[0]!, option, { '': 0.09 })
    expect(got).toEqual({
      switch: 1, switchHabit: expect.closeTo(Math.log(0.1)), switchThreatened: 1, switchNoDamage: 1,
      switchInSafer: expect.any(Number), switchInThreat: expect.any(Number), switchDropped: 1, switchFirstTurn: 1,
      // Moonblast hits Garchomp super effectively, Corviknight resists it; Sylveon is immune to Dragon Claw; turn 1 is early.
      switchAfterFakeOut: 0, switchAfterStall: 0, switchWeak: 1, switchWeakNew: 0, switchWalled: 1, switchPartnerFainted: 0, switchEarly: 1, switchLate: 0,
      switchSlowed: 0, switchAsleep: 0, switchLocked: 0, switchLockedWeak: 0, switchInResists: 1, switchInFakeOut: 0, switchInIntimidate: 0, switchInNew: 1,
    })
    expect(got.switchInSafer).toBeGreaterThan(0)
    expect(got.switchInThreat).toBeGreaterThan(0)
    expect(Object.values(switchFeatures(position, position.own.active[0]!, { move: 'Dragon Claw' }, {}))).toEqual(Object.keys(got).map(() => 0))
  })

  it('knows a Choice lock into a move that does little, and a walled attacker', () => {
    const position = at(
      team(mon('Garchomp', ['Dragon Claw', 'Protect'], { item: 'Choice Scarf', barred: ['Protect'] })),
      team(mon('Sylveon', [])),
      { turn: 8 },
    )
    const got = switchFeatures(position, position.own.active[0]!, { move: '', switchTo: mon('Snorlax', []) }, {})
    expect(got).toMatchObject({ switchWalled: 1, switchLocked: 1, switchLockedWeak: 1, switchEarly: 0, switchLate: 1 })
  })

  it('knows a foe that has just come in, and what an incoming Pokémon brings', () => {
    const own = team(mon('Garchomp', ['Dragon Claw'], { fakedOut: true }))
    own.lostLast = true
    const incoming = mon('Incineroar', ['Fake Out'], { ability: 'Intimidate' })
    own.bench = [incoming]
    const position = at(own, team(mon('Weavile', ['Icicle Crash'], { firstTurn: true })), { turn: 2 })
    const got = switchFeatures(position, own.active[0]!, { move: '', switchTo: incoming }, {})
    expect(got).toMatchObject({
      switchAfterFakeOut: 1, switchWeak: 1, switchWeakNew: 1, switchPartnerFainted: 1,
      switchInFakeOut: 1, switchInIntimidate: 1, switchInNew: 0, switchInResists: 1,
    })
  })
})

// Chomp holds a Choice Scarf and loses it, Whim gets Encored, then Taunted.
const LIMITS = `|player|p1|Ann|1|
|player|p2|Bob|2|
|showteam|p1|Garchomp||ChoiceScarf|RoughSkin|DragonClaw,RockSlide,Protect|Jolly|]Whimsicott||FocusSash|Prankster|Tailwind,Moonblast,Protect|Timid|
|showteam|p2|Incineroar||SitrusBerry|Intimidate|FakeOut,Protect|Careful|]Snorlax||Leftovers|ThickFat|BodySlam,Protect|Careful|
|switch|p1a: Chomp|Garchomp, L50|100/100
|switch|p1b: Whim|Whimsicott, L50|100/100
|switch|p2a: Cat|Incineroar, L50|100/100
|switch|p2b: Lax|Snorlax, L50|100/100
|turn|1
|move|p1a: Chomp|Dragon Claw|p2a: Cat
|move|p1b: Whim|Tailwind|p1b: Whim
|-start|p1b: Whim|Encore
|turn|2
|move|p1a: Chomp|Rock Slide|p2a: Cat
|move|p1b: Whim|Tailwind|p1b: Whim
|-end|p1b: Whim|Encore
|-start|p1b: Whim|move: Taunt
|-enditem|p1a: Chomp|Choice Scarf|[from] move: Knock Off|[of] p2a: Cat
|turn|3
|move|p1a: Chomp|Protect|p1a: Chomp
|move|p1b: Whim|Moonblast|p2a: Cat
|turn|4
|win|Ann`.split('\n')

describe('readDecisions, what just happened', () => {
  it('knows who used Fake Out, who came in and who lost a partner on the previous turn', () => {
    const log = [...SWITCHES.slice(0, SWITCHES.indexOf('|turn|1') + 1),
      '|move|p2a: Cat|Fake Out|p1b: Whim', '|switch|p2b: Boo|Gengar, L50|100/100', '|faint|p1b: Whim', '|turn|2',
      '|move|p2a: Cat|Protect|p2a: Cat', '|move|p1a: Chomp|Dragon Claw|p2a: Cat', '|win|Ann']
    const second = readDecisions(log)!.decisions.filter(d => d.position.turn === 2)
    const [chomp, cat] = ['Garchomp', 'Incineroar'].map(s => second.find(d => d.actor.species === s)!)
    expect(cat!.actor).toMatchObject({ fakedOut: true, firstTurn: false, last: 'fakeout' })
    expect(chomp!.position.foe.active.find(f => f.species === 'Gengar')!.last).toBe('')
    expect(chomp!.position.foe.active.map(f => [f.species, f.firstTurn, f.fakedOut])).toEqual([['Incineroar', false, true], ['Gengar', true, false]])
    expect([chomp!.position.own.lostLast, chomp!.position.foe.lostLast]).toEqual([true, false])
  })
})

describe('readDecisions with limits', () => {
  it('leaves out what a Choice item, Encore and Taunt forbid', () => {
    const { decisions, skipped } = readDecisions(LIMITS)!
    const offered = decisions.map(d => [d.actor.species, ...new Set(d.options.map(o => o.move))])
    expect(offered).toEqual([
      ['Garchomp', 'Dragon Claw', 'Rock Slide', 'Protect'],
      ['Whimsicott', 'Tailwind', 'Moonblast', 'Protect'],
      // Turn 2: Encore.
      ['Whimsicott', 'Tailwind'],
      // Turn 3: the Scarf is gone and Taunt leaves only the attack.
      ['Garchomp', 'Dragon Claw', 'Rock Slide', 'Protect'],
      ['Whimsicott', 'Moonblast'],
    ])
    // The Rock Slide of a Pokémon locked into Dragon Claw shows the tracking and the log disagreeing.
    expect(skipped['barred by the tracking']).toBe(1)
  })
})

describe('features of threats, costs and priority', () => {
  it('rates a target by what it can do back', () => {
    const position = at(
      team(mon('Garchomp', ['Dragon Claw']), mon('Whimsicott', [], { hp: 0.1 })),
      team(mon('Incineroar', ['Flare Blitz'], { firstTurn: true, stalled: true })),
    )
    expect(fired(position, 'Dragon Claw')).toMatchObject({ targetThreat: expect.any(Number), targetKoThreat: 1, targetFirstTurn: 1, targetStalled: 1 })
  })

  it('grades the need for Protect', () => {
    const position = at(
      team(mon('Whimsicott', ['Protect', 'Moonblast'], { hp: 0.05 })),
      team(mon('Incineroar', ['Fake Out', 'Flare Blitz'], { firstTurn: true }), mon('Snorlax', ['Body Slam'])),
    )
    expect(fired(position, 'Protect')).toMatchObject({ protectDanger: 1, protectDouble: 1, protectFakeOut: 1 })
  })

  it('knows the cost of a move, and priority that finishes or saves', () => {
    const position = at(
      team(mon('Rillaboom', ['Grassy Glide', 'Wood Hammer', 'Close Combat'], { hp: 0.2 })),
      team(mon('Weavile', ['Icicle Crash'], { hp: 0.05 })),
      { terrain: 'grassyterrain' },
    )
    expect(fired(position, 'Grassy Glide')).toMatchObject({ priority: 1, priorityFinish: 1, priorityNeeded: 1 })
    expect(fired(position, 'Wood Hammer')).toMatchObject({ recoil: 1, recoilLowHp: 1 })
    expect(fired(position, 'Close Combat')).toMatchObject({ selfDrop: 1 })
    expect(fired({ ...position, terrain: '' }, 'Grassy Glide')).not.toHaveProperty('priority')
  })
})

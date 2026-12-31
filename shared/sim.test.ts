import { Battle } from '@pkmn/sim'
import type { ID } from '@pkmn/sim'
import { describe, expect, it } from 'vitest'
import type { Member } from './dex'
import { field } from './field'
import { features, readDecisions } from './policy'
import { showdownReplay } from './replay'
import { readSheet } from './sheets'
import { FORMAT } from './showdown'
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

// The tests play the site's bot, on habits alone. The planner takes seconds per game: the tests that are
// about it turn it on with one try an option, and put the site's settings back.
const planner = (p1: 'none' | 'few' | 'all', p2 = p1) => Object.assign(sim.settings, { plan: { p1, p2 }, tries: 1 })
const site = () => Object.assign(sim.settings, { plan: { p1: 'none', p2: 'none' }, tries: 3 })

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
  }, 60_000)

  it('makes the stronger team win', () => {
    let wins = 0
    for (let seed = 0; seed < 20; seed++) wins += playGame(STRONG, WEAK, seed)
    expect(wins).toBeGreaterThanOrEqual(19)
  }, 60_000)

  it('gives the simulator only choices it accepts, across the common teams', () => {
    for (let i = 0; i < field.length; i++) playGame(field[i]!.members, field[(i + 7) % field.length]!.members, i)
    expect(sim.refused).toEqual([])
  }, 60_000)

  it('wins more when it looks ahead than when it does not, with the same team', () => {
    let wins = 0
    for (let seed = 0; seed < 20; seed++) {
      const first = seed % 2 === 0
      if (first) planner('few', 'none')
      else planner('none', 'few')
      const result = playGame(STRONG, STRONG, seed)
      wins += first ? result : 1 - result
    }
    site()
    // More than half of 20: a small sample, so the bar is "better than even". `pnpm duel` measures the real margin.
    expect(wins).toBeGreaterThan(10)
  }, 180_000)

  it('can try every move without a choice the simulator refuses', () => {
    planner('all')
    for (let i = 0; i < 2; i++) playGame(field[i]!.members, field[i + 5]!.members, i)
    site()
    expect(sim.refused).toEqual([])
  }, 180_000)

  it('can pick moves with the learned model, repeatably and without a refused choice', () => {
    for (const policy of ['best', 'sample'] as const) {
      sim.settings.policy = { p1: policy, p2: policy }
      const results = [0, 1].map(i => playGame(field[i]!.members, field[i + 3]!.members, i))
      expect([0, 1].map(i => playGame(field[i]!.members, field[i + 3]!.members, i))).toEqual(results)
    }
    sim.settings.policy = { p1: 'off', p2: 'off' }
    expect(sim.refused).toEqual([])
  }, 180_000)

  it('can let the model guide the planner, repeatably and without a refused choice', () => {
    planner('few')
    for (const [i, guide] of (['on', 'random', 'switch', 'habits'] as const).entries()) {
      sim.settings.guide = { p1: guide, p2: guide }
      const result = playGame(field[i]!.members, field[i + 3]!.members, i)
      expect(playGame(field[i]!.members, field[i + 3]!.members, i)).toBe(result)
    }
    site()
    sim.settings.guide = { p1: 'off', p2: 'off' }
    expect(sim.refused).toEqual([])
  }, 180_000)

  it('brings four of six, by the model or by habits', () => {
    const teams = [field[0]!.members, field[1]!.members]
    for (const bring of ['model', 'habits'] as const) {
      sim.settings.bring = { p1: bring, p2: bring }
      expect([0, 0.5, 1]).toContain(playGame(teams[0]!, teams[1]!, 1))
      const battle = new Battle({ formatid: FORMAT, seed: '1,2,3,4' })
      for (const [i, seat] of (['p1', 'p2'] as const).entries()) {
        const team = teams[i]!.map(m => ({ ...m, name: m.species, level: 50, gender: '', evs: m.sp }))
        battle.setPlayer(seat, { name: seat, team: team as never })
      }
      for (const side of battle.sides) expect(sim.pickTeam(battle, side)).toMatch(/^team (?!.*(\d).*\1)[1-6]{4}$/)
    }
    sim.settings.bring = { p1: 'model', p2: 'model' }
    expect(sim.refused).toEqual([])
  }, 60_000)

  it('tells a benched Pokémon that was on the field from one that never was', () => {
    const battle = new Battle({ formatid: FORMAT, seed: '1,2,3,4' })
    const team = STRONG.map(m => ({ ...m, name: m.species, level: 50, gender: '', evs: m.sp }))
    for (const seat of ['p1', 'p2'] as const) battle.setPlayer(seat, { name: seat, team: team as never })
    battle.makeChoices('team 1234', 'team 1234')
    battle.makeChoices('switch 3, move fakeout 1', 'default')
    const side = battle.sides[0]!
    const position = sim.positionOf(battle, side)
    const isNew = sim.switchOptions(side, position).map(o => [o.switchTo!.base, !position.own.bench.includes(o.switchTo!)])
    expect(Object.fromEntries(isNew)).toEqual({ Sneasler: false, Basculegion: true })
  })

  it('sees in a live battle the position a replay of it shows', () => {
    const sheets = [
      ['Incineroar||SitrusBerry|Intimidate|FakeOut,FlareBlitz,Protect,PartingShot', 'Pelipper||FocusSash|Drizzle|Hurricane,Tailwind,Protect,WeatherBall'],
      ['Garchomp||LifeOrb|RoughSkin|DragonClaw,RockSlide,Protect,SwordsDance', 'Sneasler||WhiteHerb|Unburden|CloseCombat,DireClaw,FakeOut,Protect'],
    ].map(sheet => sheet.join(']'))
    const battle = new Battle({ formatid: FORMAT, seed: '1,2,3,4' })
    for (const [i, seat] of (['p1', 'p2'] as const).entries()) {
      const team = readSheet(sheets[i]!).team.map(m => ({ ...m, name: m.species, level: 50, gender: '', evs: m.sp }))
      battle.setPlayer(seat, { name: seat, team: team as never })
    }
    battle.makeChoices('team 12', 'team 12')
    const live = battle.sides.map(side => sim.positionOf(battle, side))
    battle.makeChoices('default', 'default')
    const lines = [`|showteam|p1|${sheets[0]}`, `|showteam|p2|${sheets[1]}`, ...battle.log.join('\n').split('\n'), '|win|p1']

    const first = readDecisions(lines)!.decisions.filter(d => d.actor.firstTurn)
    expect(first.length).toBeGreaterThan(1)
    for (const { position, actor, options } of first) {
      const mine = live.find(p => p.own.active.some(a => a.species === actor.species))!
      expect(mine).toEqual(position)
      const me = mine.own.active.find(a => a.slot === actor.slot)!
      for (const option of options) {
        const target = mine.foe.active.find(t => t.slot === option.target?.slot)
        expect(features(mine, me, { move: option.move, target }, {})).toEqual(features(position, actor, option, {}))
      }
    }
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

  it('rates the damage Aegislash deals and takes, whose plain name the calculator lacks', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID })
    battle.setPlayer('p1', { name: 'a', team: [set('Aegislash', 'Stance Change', ['shadowball'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Gengar', 'Cursed Body', ['shadowball'])] as never })
    const [aegislash, gengar] = battle.sides.map(side => side.pokemon[0]!)
    expect(sim.damage(battle, aegislash!, gengar!, 'shadowball')).toBeGreaterThan(0)
    expect(sim.damage(battle, gengar!, aegislash!, 'shadowball')).toBeGreaterThan(0)
  })

  it('rates Last Respects and Supreme Overlord higher for every ally that has fainted', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID })
    battle.setPlayer('p1', { name: 'a', team: [set('Basculegion', 'Adaptability', ['lastrespects']), set('Kingambit', 'Supreme Overlord', ['ironhead'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Incineroar', 'Blaze', ['flareblitz'])] as never })
    const [basculegion, kingambit] = battle.sides[0]!.pokemon
    const target = battle.sides[1]!.pokemon[0]!
    const before = [sim.damage(battle, basculegion!, target, 'lastrespects'), sim.damage(battle, kingambit!, target, 'ironhead')]
    battle.sides[0]!.totalFainted = 2
    expect(sim.damage(battle, basculegion!, target, 'lastrespects')).toBeGreaterThan(2.5 * before[0]!)
    expect(sim.damage(battle, kingambit!, target, 'ironhead')).toBeGreaterThan(1.15 * before[1]!)
  })

  it('rates a hit by the burn, the screens and the allies around it', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID })
    battle.setPlayer('p1', { name: 'a', team: [set('Garchomp', 'Rough Skin', ['dragonclaw']), set('Conkeldurr', 'Guts', ['drainpunch'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Incineroar', 'Blaze', ['flareblitz']), set('Maushold', 'Friend Guard', ['followme'])] as never })
    const [garchomp, conkeldurr] = battle.sides[0]!.pokemon
    const [target, maushold] = battle.sides[1]!.pokemon
    const hit = () => sim.damage(battle, garchomp!, target!, 'dragonclaw')
    const plain = hit()
    const gutsy = sim.damage(battle, conkeldurr!, target!, 'drainpunch')

    garchomp!.status = 'brn' as ID
    conkeldurr!.status = 'brn' as ID
    expect(hit()).toBeCloseTo(plain / 2, 1)
    expect(sim.damage(battle, conkeldurr!, target!, 'drainpunch')).toBeGreaterThan(1.3 * gutsy)
    garchomp!.status = '' as ID

    battle.sides[1]!.sideConditions.reflect = {} as never
    expect(hit()).toBeLessThan(0.75 * plain)
    delete battle.sides[1]!.sideConditions.reflect

    // Friend Guard works from the field only.
    expect(hit()).toBeCloseTo(plain, 5)
    battle.sides[1]!.active = [target!, maushold!]
    target!.isActive = maushold!.isActive = true
    expect(hit()).toBeLessThan(0.8 * plain)
  })

  it('knows which foes shrug off a status move and what Intimidate does on the way in', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID })
    battle.setPlayer('p1', { name: 'a', team: [set('Whimsicott', 'Prankster', ['encore']), set('Venusaur', 'Chlorophyll', ['sleeppowder']),
      set('Incineroar', 'Intimidate', ['flareblitz']), set('Incineroar', 'Blaze', ['flareblitz'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Kingambit', 'Defiant', ['kowtowcleave']), set('Gholdengo', 'Good as Gold', ['shadowball']),
      set('Rillaboom', 'Grassy Surge', ['woodhammer']), set('Garchomp', 'Rough Skin', ['earthquake'])] as never })
    const [whimsicott, venusaur, intimidator, plain] = battle.sides[0]!.pokemon
    const [kingambit, gholdengo, rillaboom, garchomp] = battle.sides[1]!.pokemon
    const move = (id: string) => battle.dex.moves.get(id)
    expect(sim.shrugsOff(whimsicott!, kingambit!, move('encore'))).toBe(true)
    expect(sim.shrugsOff(whimsicott!, gholdengo!, move('encore'))).toBe(true)
    expect(sim.shrugsOff(whimsicott!, garchomp!, move('encore'))).toBe(false)
    expect(sim.shrugsOff(venusaur!, rillaboom!, move('sleeppowder'))).toBe(true)
    expect(sim.shrugsOff(venusaur!, garchomp!, move('sleeppowder'))).toBe(false)
    expect(sim.shrugsOff(venusaur!, garchomp!, move('thunderwave'))).toBe(true)

    // Two Incineroar on the bench against physical attackers: the one with Intimidate trades better.
    battle.sides[0]!.active = [whimsicott!, venusaur!]
    battle.sides[1]!.active = [kingambit!, garchomp!]
    for (const p of [whimsicott, venusaur, kingambit, garchomp]) p!.isActive = true
    const ranked = sim.bench(battle, battle.sides[0]!, new Set())
    expect(ranked[0]!.p).toBe(intimidator)
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score)
    expect(ranked[1]!.p).toBe(plain)
  })

  it('values a hit that lands before the foe moves', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID })
    battle.setPlayer('p1', { name: 'a', team: [set('Basculegion', 'Adaptability', ['wavecrash', 'aquajet']), set('Rillaboom', 'Overgrow', ['grassyglide'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Regieleki', 'Transistor', ['thunderbolt']), set('Farigiraf', 'Armor Tail', ['psychic'])] as never })
    const [basculegion, rillaboom] = battle.sides[0]!.pokemon
    const [regieleki, farigiraf] = battle.sides[1]!.pokemon
    battle.sides[0]!.active = [basculegion!, rillaboom!]
    // Farigiraf comes in later: next to it Aqua Jet would not land on Regieleki either.
    battle.sides[1]!.active = [regieleki!]
    for (const p of [basculegion, rillaboom, regieleki, farigiraf]) p!.isActive = true
    const request = { moves: [{ id: 'wavecrash', target: 'normal' }, { id: 'aquajet', target: 'normal' }] }
    const pick = () => sim.pickMove(battle, battle.sides[0]!, basculegion!, request, new Map())

    // Against a faster foe at full HP the stronger move; once either knocks it out, the one that does so before it attacks.
    expect(pick()).toBe('move 1 1')
    regieleki!.hp = Math.floor(regieleki!.maxhp / 10)
    expect(pick()).toBe('move 2 1')
    regieleki!.hp = 1
    expect(pick()).toBe('move 2 1')

    battle.sides[1]!.active = [regieleki!, farigiraf!]
    expect(pick()).toMatch(/^move 1/)

    // Grassy Glide has priority on Grassy Terrain only, which Armor Tail then stops.
    expect(sim.damage(battle, rillaboom!, farigiraf!, 'grassyglide')).toBeGreaterThan(0)
    battle.field.terrain = 'grassyterrain' as ID
    expect(sim.damage(battle, rillaboom!, farigiraf!, 'grassyglide')).toBe(0)
  })

  it('aims no priority move at a side with Armor Tail, its holder or the partner', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID })
    battle.setPlayer('p1', { name: 'a', team: [set('Incineroar', 'Blaze', ['fakeout', 'flareblitz']), set('Whimsicott', 'Prankster', ['encore', 'moonblast'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Farigiraf', 'Armor Tail', ['psychic']), set('Garchomp', 'Rough Skin', ['dragonclaw'])] as never })
    const [incineroar, whimsicott] = battle.sides[0]!.pokemon
    const [farigiraf, garchomp] = battle.sides[1]!.pokemon
    for (const side of battle.sides) {
      side.active = [...side.pokemon]
      for (const p of side.active) p.isActive = true
    }
    const encore = battle.dex.moves.get('encore')
    for (const foe of [farigiraf!, garchomp!]) {
      expect(sim.damage(battle, incineroar!, foe, 'fakeout')).toBe(0)
      expect(sim.damage(battle, incineroar!, foe, 'flareblitz')).toBeGreaterThan(0)
      expect(sim.shrugsOff(whimsicott!, foe, encore)).toBe(true)
    }
    // Gone with its holder.
    farigiraf!.fainted = true
    expect(sim.damage(battle, incineroar!, garchomp!, 'fakeout')).toBeGreaterThan(0)
    expect(sim.shrugsOff(whimsicott!, garchomp!, encore)).toBe(false)
  })

  it('knows that a second hit on a foe already knocked out lands on the one beside it', () => {
    const set = (species: string, moves: string[], evs = {}) =>
      ({ name: species, species, item: '', ability: 'Pressure', nature: 'Hardy', moves, level: 50, gender: '', evs, ivs: {} })
    const start = () => {
      const battle = new Battle({ formatid: 'championsdoubles' as ID, seed: '1,2,3,4' })
      battle.setPlayer('p1', { name: 'a', team: [set('Regieleki', ['thunderbolt']), set('Basculegion', ['wavecrash', 'aquajet'])] as never })
      battle.setPlayer('p2', { name: 'b', team: [set('Charizard', ['protect', 'heatwave']), set('Snorlax', ['protect', 'bodyslam'])] as never })
      if (battle.sides[0]!.activeRequest && 'teamPreview' in battle.sides[0]!.activeRequest) battle.makeChoices('team 12', 'team 12')
      return battle
    }
    // The simulator does it: both aim at Charizard, the first knocks it out, Snorlax takes the second.
    const played = start()
    const [charizard, snorlax] = played.sides[1]!.active
    charizard!.hp = 1
    played.makeChoices('move 1 1, move 1 1', 'move 2, move 2 1')
    expect(charizard!.fainted).toBe(true)
    expect(snorlax!.hp).toBeLessThan(snorlax!.maxhp)

    const battle = start()
    const [, basculegion] = battle.sides[0]!.active
    const [target] = battle.sides[1]!.active
    target!.hp = 1
    const picks = (id: string, partner?: string) => {
      const request = { moves: [{ id, target: 'normal' }] }
      const seen: Record<string, number> = {}
      for (let i = 0; i < 100; i++) {
        const choice = sim.pickMove(battle, battle.sides[0]!, basculegion!, request, new Map(partner ? [[target!, 1]] : []), false, partner)
        seen[choice] = (seen[choice] ?? 0) + 1
      }
      return seen
    }
    // Behind a partner that cannot miss, either aim hits Snorlax: neither is ruled out.
    expect(Object.keys(picks('wavecrash', 'thunderbolt')).sort()).toEqual(['move 1 1', 'move 1 2'])
    // Ahead of it, a finish sends the partner's stronger hit into Snorlax.
    expect(picks('aquajet', 'thunderbolt')['move 1 1']).toBeGreaterThan(80)
  })

  it('never switches both Pokémon out by choice on the same turn', () => {
    let single = 0
    for (let i = 0; i < 20; i++) {
      playGame(field[i % field.length]!.members, field[(i + 3) % field.length]!.members, i, undefined, undefined, (battle, side, choice) => {
        if (!side.activeRequest || !('active' in side.activeRequest)) return
        const switches = choice.split(', ').filter(part => part.startsWith('switch')).length
        expect(switches).toBeLessThan(2)
        single += switches
      })
    }
    expect(single).toBeGreaterThan(0)
  }, 60_000)

  it('plays support moves for what the partner does and for what they can change', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID, seed: '1,2,3,4' })
    battle.setPlayer('p1', { name: 'a', team: [set('Indeedee-F', 'Psychic Surge', ['followme', 'helpinghand', 'psychic']), set('Regidrago', 'Dragon\'s Maw', ['dragonenergy', 'dragonclaw']),
      set('Incineroar', 'Blaze', ['fakeout', 'flareblitz']), set('Regieleki', 'Transistor', ['tailwind', 'recover', 'thunderbolt'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Kangaskhan', 'Inner Focus', ['doubleedge']), set('Garchomp', 'Rough Skin', ['earthquake']),
      set('Torkoal', 'Drought', ['eruption']), set('Snorlax', 'Thick Fat', ['bodyslam'])] as never })
    const [indeedee, regidrago, incineroar, regieleki] = battle.sides[0]!.pokemon
    const [kangaskhan, garchomp, torkoal, snorlax] = battle.sides[1]!.pokemon
    const lead = (one: typeof indeedee, two: typeof indeedee) => {
      for (const p of battle.sides[0]!.pokemon) p.isActive = p === one || p === two
      battle.sides[0]!.active = [one!, two!]
    }
    battle.sides[1]!.active = battle.sides[1]!.pokemon.slice(0, 2)
    for (const p of battle.sides[1]!.active) p.isActive = true
    const request = (p: typeof indeedee) => ({ moves: p!.moves.map(id => ({ id, target: battle.dex.moves.get(id).target as string })) })
    /** How often each choice comes out of 200 picks. */
    const picks = (me: typeof indeedee, partner?: string) => {
      const seen: Record<string, number> = {}
      for (let i = 0; i < 200; i++) {
        const choice = sim.pickMove(battle, battle.sides[0]!, me!, request(me), new Map(), false, partner)
        seen[choice] = (seen[choice] ?? 0) + 1
      }
      return (choice: string) => seen[choice] ?? 0
    }

    // Follow Me covers the partner's big hit more often than a plain one, and never a partner that protects or leaves.
    lead(indeedee, regidrago)
    expect(picks(indeedee, 'dragonenergy')('move 1')).toBeGreaterThan(picks(indeedee, 'dragonclaw')('move 1') + 20)
    expect(picks(indeedee, 'protect')('move 1')).toBe(0)
    expect(picks(indeedee, '')('move 1')).toBe(0)
    // Helping Hand only goes behind an attack.
    expect(picks(indeedee, 'dragonclaw')('move 2 -2')).toBeGreaterThan(0)
    expect(picks(indeedee, 'protect')('move 2 -2')).toBe(0)

    // Fake Out is not aimed at a foe that does not flinch.
    lead(incineroar, regidrago)
    const fake = picks(incineroar)
    expect(fake('move 1 1')).toBe(0)
    expect(fake('move 1 2')).toBeGreaterThan(100)

    // Tailwind is set to outrun a foe, not by a side that already outruns them all. A healing move waits for the HP to be down.
    lead(regieleki, regidrago)
    const slower = picks(regieleki)
    expect(slower('move 1')).toBeGreaterThan(0)
    expect(slower('move 2')).toBe(0)
    kangaskhan!.fainted = garchomp!.fainted = true
    battle.sides[1]!.active = [torkoal!, snorlax!]
    regieleki!.hp = Math.floor(regieleki!.maxhp / 3)
    const faster = picks(regieleki)
    expect(faster('move 1')).toBe(0)
    expect(faster('move 2')).toBeGreaterThan(0)
  })

  it('aims a burn at the physical attacker and keeps Wide Guard for a foe with a spread move', () => {
    const set = (species: string, ability: string, moves: string[]) =>
      ({ name: species, species, item: '', ability, nature: 'Hardy', moves, level: 50, gender: '', evs: {}, ivs: {} })
    const battle = new Battle({ formatid: 'championsdoubles' as ID, seed: '1,2,3,4' })
    battle.setPlayer('p1', { name: 'a', team: [set('Rotom-Wash', 'Levitate', ['willowisp', 'wideguard', 'hydropump']), set('Incineroar', 'Blaze', ['flareblitz'])] as never })
    battle.setPlayer('p2', { name: 'b', team: [set('Hydreigon', 'Levitate', ['dracometeor', 'amovenobodyknows']), set('Garchomp', 'Rough Skin', ['dragonclaw'])] as never })
    for (const side of battle.sides) {
      side.active = side.pokemon.slice(0, 2)
      for (const p of side.active) p.isActive = true
    }
    // A move the simulator does not know is read without a crash.
    const rotom = battle.sides[0]!.pokemon[0]!
    const request = { moves: rotom.moves.map(id => ({ id, target: battle.dex.moves.get(id).target as string })) }
    const seen = new Set<string>()
    for (let i = 0; i < 300; i++) seen.add(sim.pickMove(battle, battle.sides[0]!, rotom, request, new Map()))
    expect(seen.has('move 1 2')).toBe(true)
    expect(seen.has('move 1 1')).toBe(false)
    expect(seen.has('move 2')).toBe(false)
  })

  it('judges a walled Regidrago better off switching out than attacking', () => {
    // Regidrago and Whimsicott lead into Floette and Whimsicott: its Dragon moves do nothing to either.
    // Written out: the field changes with the daily refresh.
    const set = (species: string, item: string, ability: string, nature: string, stat: 'atk' | 'spa', moves: string[]): Member =>
      ({ species, item, ability, nature, moves, sp: { hp: 2, atk: 0, def: 0, spa: 0, spd: 0, spe: 32, [stat]: 32 } })
    const whimsicott = set('Whimsicott', 'Focus Sash', 'Prankster', 'Timid', 'spa', ['Moonblast', 'Tailwind', 'Encore', 'Protect'])
    const mine = [
      set('Regidrago', 'Life Orb', 'Dragon\'s Maw', 'Timid', 'spa', ['Dragon Energy', 'Draco Meteor', 'Earth Power', 'Protect']),
      whimsicott,
      set('Metagross', 'Metagrossite', 'Clear Body', 'Adamant', 'atk', ['Iron Head', 'Psychic Fangs', 'Stomping Tantrum', 'Protect']),
      set('Sneasler', 'Psychic Seed', 'Unburden', 'Adamant', 'atk', ['Dire Claw', 'Close Combat', 'Rock Tomb', 'Protect']),
    ]
    const foe = [
      set('Floette-Eternal', 'Floettite', 'Flower Veil', 'Modest', 'spa', ['Protect', 'Dazzling Gleam', 'Calm Mind', 'Moonblast']),
      whimsicott,
      set('Garchomp', 'Life Orb', 'Rough Skin', 'Jolly', 'atk', ['Protect', 'Rock Slide', 'Dragon Claw', 'Stomping Tantrum']),
      set('Kingambit', 'Assault Vest', 'Defiant', 'Adamant', 'atk', ['Kowtow Cleave', 'Sucker Punch', 'Iron Head', 'Low Kick']),
    ]
    sim.settings.four = { p1: [0, 1, 2, 3], p2: [0, 1, 2, 3] }
    let seen = false
    const before = JSON.stringify([sim.settings.depth, sim.settings.tries])
    playGame(mine, foe, 1, undefined, undefined, (battle, side, choice) => {
      // Turn 0 is the team preview: the first choice of moves comes on turn 1.
      if (seen || side.id !== 'p1' || !battle.turn) return
      seen = true
      const partner = choice.split(', ')[1]!
      // The site's three tries leave the order of the options to luck.
      sim.settings.tries = 30
      const [regidrago] = sim.rateOptions(battle, side, `move 1, ${partner}`)
      sim.settings.tries = 3
      expect(regidrago!.reduce((a, b) => (b.score > a.score ? b : a)).option).toMatch(/^switch/)
      // Dragon Energy into two Fairies leaves more on the table than the switch does.
      const leave = regidrago!.find(o => o.option.startsWith('switch'))!.option
      expect(sim.judged(battle, side, `${leave}, ${partner}`)).toBeLessThan(sim.judged(battle, side, `move 1, ${partner}`))
    })
    sim.settings.four = {}
    expect(seen).toBe(true)
    expect(JSON.stringify([sim.settings.depth, sim.settings.tries])).toBe(before)
  }, 60_000)

  it('plays the same game whether it is judged or not', () => {
    const logs = [undefined, (battle: Battle, side: Battle['sides'][number], choice: string) => void sim.judged(battle, side, choice)].map((judge) => {
      let log: string[] = []
      playGame(field[0]!.members, field[1]!.members, 3, l => (log = l), undefined, judge)
      return log.filter(l => !l.startsWith('|t:|'))
    })
    expect(logs[1]).toEqual(logs[0])
  }, 60_000)

  it('needs a move on every member', () => {
    expect(playable(STRONG)).toBe(true)
    expect(playable([{ ...STRONG[0]!, moves: [] }])).toBe(false)
    expect(playable([])).toBe(false)
  })
})

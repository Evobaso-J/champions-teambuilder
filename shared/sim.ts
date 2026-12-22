// Plays Champions doubles games between two teams with the Pokémon Showdown simulator.
// Both sides are driven by the same bot, so a win rate compares teams, not players. The bot
// weighs damage against what real players do with each Pokémon (shared/playbook.json).
// This file pulls in the whole simulator: load it with a dynamic import.
import { Battle, Dex } from '@pkmn/sim'
import type { ID, ModData, PRNGSeed } from '@pkmn/sim'
// @ts-expect-error the package ships these types but leaves them out of its export map
import * as champions from '@pkmn/mods/champions'
import { Field, Move, Pokemon, calculate } from '@smogon/calc'
import { gen } from './dex'
import type { Member } from './dex'
import playbookJson from './playbook.json'

Dex.mod('champions' as ID, champions as unknown as ModData)

// The in-game rules that matter to a simulated game: bring 6, pick 4, level 50.
Dex.formats.extend([{
  name: 'Champions Doubles',
  mod: 'champions',
  gameType: 'doubles',
  ruleset: ['Team Preview', 'Cancel Mod', 'Picked Team Size = 4', 'Adjust Level = 50'],
} as never])
const FORMAT = 'championsdoubles' as ID

type Sim = Battle['sides'][number]['pokemon'][number]
type Side = Battle['sides'][number]

const WEATHER = { sunnyday: 'Sun', raindance: 'Rain', sandstorm: 'Sand', snowscape: 'Snow' } as const
const TERRAIN = { electricterrain: 'Electric', grassyterrain: 'Grassy', psychicterrain: 'Psychic', mistyterrain: 'Misty' } as const
// Moves that hit a random foe (Struggle, Outrage) take no target.
const SINGLE_TARGET = ['normal', 'any', 'adjacentFoe']

const IVS = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }
const toSet = (m: Member) => ({
  name: m.species, species: m.species, item: m.item, ability: m.ability, nature: m.nature,
  moves: m.moves, level: 50, gender: '', evs: m.sp, ivs: IVS,
})

/** Average damage of `move` as a fraction of the defender's full HP, from the current battle state. */
function damage(battle: Battle, attacker: Sim, defender: Sim, move: string): number {
  const mon = (p: Sim) => {
    // A Pokémon that can still Mega Evolve is rated as its Mega: that is how it will fight.
    const mega = p.canMegaEvo ? battle.dex.species.get(p.canMegaEvo) : null
    return new Pokemon(gen, mega?.name ?? p.species.name, {
      level: 50, item: p.item ? p.getItem().name : undefined, ability: mega?.abilities[0] ?? p.getAbility().name,
      nature: p.set.nature, evs: p.set.evs, boosts: p.boosts, curHP: p.hp,
    })
  }
  try {
    const field = new Field({
      gameType: 'Doubles',
      weather: WEATHER[battle.field.weather as keyof typeof WEATHER],
      terrain: TERRAIN[battle.field.terrain as keyof typeof TERRAIN],
    })
    const [lo, hi] = calculate(gen, mon(attacker), mon(defender), new Move(gen, move), field).range()
    return (lo + hi) / 2 / defender.maxhp
  }
  catch {
    // The calculator and the simulator are released separately: a Pokémon only one of them knows counts as no damage.
    return 0
  }
}

const attacks = (p: Sim) => p.moves.filter(id => p.battle.dex.moves.get(id).category !== 'Status')
/** The strongest hit `attacker` has into `defender`, as a fraction of its full HP. */
const bestDamage = (battle: Battle, attacker: Sim, defender: Sim) =>
  Math.max(0, ...attacks(attacker).map(id => damage(battle, attacker, defender, id)))

const alive = (list: Sim[]) => list.filter(p => p && !p.fainted)

interface Habits { bring: number, lead: number, switch: number, first: Record<string, number>, later: Record<string, number> }
/** How real players use each Pokémon, measured on replays by scripts/playbook.mjs. */
const playbook: { switch: number, species: Record<string, Habits>, moves: Record<string, number[]> } = playbookJson
/**
 * Switches to measure what each part of the bot changes.
 * `playbook` off: it plays on damage alone. `plan` off for a side: that side does not look ahead.
 * `depth` is how many turns the planner plays ahead, `tries` how often it tries each option with different luck.
 */
export const settings = { playbook: true, plan: { p1: true, p2: true }, depth: 2, tries: 1 }

const habits = (p: Sim) => (settings.playbook ? playbook.species[p.set.species] : undefined)
/**
 * How often players pick this move when the Pokémon has it, on its first turn out or later.
 * Falls back to the move's rate across all Pokémon; undefined when replays say too little.
 */
function habit(p: Sim, move: string): number | undefined {
  if (!settings.playbook) return undefined
  const first = p.activeMoveActions === 0
  return habits(p)?.[first ? 'first' : 'later'][move] ?? playbook.moves[move]?.[first ? 0 : 1]
}

/** How well `p` trades with these foes: what it deals minus half of what it takes. */
const matchup = (battle: Battle, p: Sim, foes: Sim[]) =>
  foes.reduce((sum, f) => sum + bestDamage(battle, p, f) - bestDamage(battle, f, p) / 2, 0)

function pickTeam(battle: Battle, side: Side): string {
  const scores = side.pokemon.map(p => matchup(battle, p, side.foe.pokemon))
  const low = Math.min(...scores)
  const range = Math.max(...scores) - low || 1
  // A weighted draw without replacement: the higher the weight, the more often a Pokémon comes first.
  const draw = (weight: number) => battle.prng.random() ** (1 / Math.max(weight, 0.01))
  // Who comes: as often as players bring that Pokémon, more so in a good matchup.
  const four = side.pokemon
    .map((p, i) => ({ p, i, score: draw((habits(p)?.bring ?? 0.66) * (0.5 + (scores[i]! - low) / range)) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
  // Who leads: as often as players lead with it.
  const order = four.map(o => ({ ...o, lead: draw(habits(o.p)?.lead ?? 0.5) })).sort((a, b) => b.lead - a.lead)
  return `team ${order.map(o => o.i + 1).join('')}`
}

/** Bench Pokémon ranked by how well they trade with the foes on the field. */
const bench = (battle: Battle, side: Side, taken: Set<Sim>) =>
  alive(side.pokemon).filter(p => !p.isActive && !taken.has(p))
    .map(p => ({ p, score: matchup(battle, p, alive(side.foe.active)) }))
    .sort((a, b) => b.score - a.score)

function pickSwitches(battle: Battle, side: Side, slots: boolean[]): string {
  const options = bench(battle, side, new Set())
  return slots.map((needed) => {
    const next = needed && options.shift()
    return next ? `switch ${side.pokemon.indexOf(next.p) + 1}` : 'pass'
  }).join(', ')
}

interface ActiveRequest {
  moves: { id: string, target: string, disabled?: boolean, pp?: number }[]
  canMegaEvo?: boolean
  trapped?: boolean
  maybeTrapped?: boolean
}

/** Picks one move for an active Pokémon. `planned` holds the damage its partner already aimed at each foe. */
function pickMove(battle: Battle, side: Side, me: Sim, req: ActiveRequest, planned: Map<Sim, number>, attacksOnly = false): string {
  const foes = alive(side.foe.active)
  const ally = alive(side.active).find(p => p !== me)
  const left = (t: Sim) => Math.max(0, t.hp / t.maxhp - (planned.get(t) ?? 0))
  const loc = (t: Sim) => side.foe.active.indexOf(t) + 1
  // What a hit is worth: the HP it removes, plus a bonus for the knock-out.
  const worth = (t: Sim, dmg: number) => Math.min(dmg, left(t)) + (left(t) > 0 && dmg >= left(t) ? 0.3 : 0)
  const mySpeed = alive(side.pokemon).reduce((s, p) => s + p.storedStats.spe, 0) / alive(side.pokemon).length
  const foeSpeed = alive(side.foe.pokemon).reduce((s, p) => s + p.storedStats.spe, 0) / alive(side.foe.pokemon).length

  // Status moves are not scored against attacks: each one is played as often as players play it.
  const played = (rate: number) => battle.prng.random() < rate
  let status = ''
  let best = { choice: '', score: -Infinity, target: undefined as Sim | undefined, dmg: 0 }
  const offer = (choice: string, score: number, target?: Sim, dmg = 0) => {
    score += battle.prng.random() * 0.05
    if (score > best.score) best = { choice, score, target, dmg }
  }

  req.moves.forEach((m, i) => {
    if (m.disabled || m.pp === 0) return
    const move = battle.dex.moves.get(m.id)
    const n = i + 1
    const usual = habit(me, move.name)
    if (move.category === 'Status') {
      if (status || attacksOnly) return
      if (move.stallingMove) {
        // Protect: twice as often as usual when a foe can knock this Pokémon out, half as often otherwise.
        const inDanger = foes.some(f => bestDamage(battle, f, me) >= me.hp / me.maxhp)
        if (!me.volatiles.stall && played((usual ?? 0.2) * (inDanger ? 2 : 0.5))) status = `move ${n}`
      }
      // Players' rates for speed control include the turns it was already up, so the bot's are raised when it is not.
      else if (m.id === 'trickroom') {
        if (!battle.field.pseudoWeather.trickroom && mySpeed < foeSpeed && played((usual ?? 0.4) * 1.6)) status = `move ${n}`
      }
      else if (m.id === 'tailwind') {
        if (!side.sideConditions.tailwind && !battle.field.pseudoWeather.trickroom && played((usual ?? 0.3) * 1.6)) status = `move ${n}`
      }
      // Other status moves: unless what they set up is already there.
      else if (usual !== undefined && played(usual) && !(
        (move.sideCondition && side.sideConditions[move.sideCondition])
        || (move.pseudoWeather && battle.field.pseudoWeather[move.pseudoWeather])
        || (move.weather && battle.field.weather === move.weather)
        || (move.terrain && battle.field.terrain === move.terrain)
        || (move.target === 'self' && move.boosts && Object.keys(move.boosts).some(stat => me.boosts[stat as 'atk'] >= 2))
      )) {
        if (SINGLE_TARGET.includes(m.target)) {
          // Aimed at the foe that hurts most; a status condition goes to one that has none yet.
          const target = foes.filter(f => !move.status || !f.status)
            .sort((x, y) => bestDamage(battle, y, me) - bestDamage(battle, x, me))[0]
          if (target && !move.heal) status = `move ${n} ${loc(target)}`
        }
        else if (m.target === 'adjacentAlly') {
          if (ally) status = `move ${n} -${side.active.indexOf(ally) + 1}`
        }
        else if (m.target !== 'adjacentAllyOrSelf') {
          status = `move ${n}`
        }
      }
      return
    }
    // Fake Out only works on the first turn out, where the flinch is worth more than its damage.
    if (m.id === 'fakeout' && me.activeMoveActions > 0) return
    const bonus = m.id === 'fakeout' ? 0.4 : 0
    // Damage decides between attacks; the move players favour gets up to twice the weight of one they avoid.
    const weight = (move.accuracy === true ? 1 : move.accuracy / 100) * (usual === undefined ? 0.75 : 0.5 + usual)
    if (SINGLE_TARGET.includes(m.target)) {
      for (const f of foes) {
        const dmg = damage(battle, me, f, m.id)
        offer(`move ${n} ${loc(f)}`, worth(f, dmg) * weight + bonus, f, dmg)
      }
    }
    else {
      let score = foes.reduce((sum, f) => sum + worth(f, damage(battle, me, f, m.id)), 0)
      if (m.target === 'allAdjacent' && ally) score -= 1.5 * Math.min(damage(battle, me, ally, m.id), ally.hp / ally.maxhp)
      offer(`move ${n}`, score * weight)
    }
  })

  if (status) return status
  if (!best.choice) {
    // Nothing scored (only unused status moves, or a forced move): take the first move the simulator allows.
    const i = Math.max(0, req.moves.findIndex(m => !m.disabled))
    const target = SINGLE_TARGET.includes(req.moves[i]?.target ?? '') && foes[0] ? ` ${loc(foes[0])}` : ''
    best.choice = `move ${i + 1}${target}`
  }
  if (best.target) planned.set(best.target, (planned.get(best.target) ?? 0) + best.dmg)
  return best.choice
}

/**
 * The bench Pokémon to bring in for `me`, or undefined to stay.
 * A Pokémon is switched out as often as players do it, mostly when a teammate trades better.
 */
function pickRetreat(battle: Battle, side: Side, me: Sim, req: ActiveRequest, taken: Set<Sim>): Sim | undefined {
  if (!settings.playbook || req.trapped || req.maybeTrapped) return
  const next = bench(battle, side, taken)[0]
  if (!next) return
  const rate = habits(me)?.switch ?? playbook.switch
  const better = next.score > matchup(battle, me, alive(side.foe.active))
  if (battle.prng.random() < rate * (better ? 2.5 : 0.3)) return next.p
}

/** A variation on the usual choice, for the planner to try: no status moves, or one slot protecting. */
interface Variation { attacksOnly?: boolean, protect?: number }

function choose(battle: Battle, side: Side, vary: Variation = {}): string {
  const req = side.activeRequest as { teamPreview?: boolean, forceSwitch?: boolean[], active?: ActiveRequest[] }
  if (req.teamPreview) return pickTeam(battle, side)
  if (req.forceSwitch) return pickSwitches(battle, side, req.forceSwitch)
  const planned = new Map<Sim, number>()
  const incoming = new Set<Sim>()
  // One Mega Evolution per game: the first Pokémon that can takes it.
  let mega = true
  return (req.active ?? []).map((active, i) => {
    const me = side.active[i]
    if (!me || me.fainted || me.volatiles.commanding) return 'pass'
    const evolve = mega && active.canMegaEvo
    const suffix = evolve ? ' mega' : ''
    if (vary.protect === i) {
      const n = active.moves.findIndex(m => !m.disabled && m.pp !== 0 && battle.dex.moves.get(m.id).stallingMove)
      if (n >= 0 && !me.volatiles.stall) {
        if (evolve) mega = false
        return `move ${n + 1}${suffix}`
      }
    }
    const retreat = !vary.attacksOnly && pickRetreat(battle, side, me, active, incoming)
    if (retreat) {
      incoming.add(retreat)
      return `switch ${side.pokemon.indexOf(retreat) + 1}`
    }
    if (evolve) mega = false
    return pickMove(battle, side, me, active, planned, vary.attacksOnly) + suffix
  }).join(', ')
}

/**
 * Lets every side that owes a choice make one, then runs the turn. All sides decide before any
 * choice is handed in, so nobody plans knowing what the other just picked.
 * A refused choice falls back to the default one.
 */
function advance(battle: Battle, pick: (side: Side) => string, onRefused?: (side: Side, choice: string) => void) {
  // Nobody reads the log as it grows, and the simulator takes a long unread log for a runaway loop.
  battle.sentLogPos = battle.log.length
  const choices = battle.sides
    .filter(side => side.activeRequest && !side.activeRequest.wait && !side.isChoiceDone())
    .map(side => ({ side, choice: pick(side) }))
  for (const { side, choice } of choices) {
    if (!side.choose(choice)) {
      onRefused?.(side, choice)
      side.choose('default')
    }
  }
  if (battle.allChoicesDone()) battle.commitChoices()
}

/** How good the position is for `side`: HP and Pokémon left on each side, or the result when the game is over. */
function standing(battle: Battle, side: Side): number {
  if (battle.ended) return battle.winner === side.name ? 10 : battle.winner ? -10 : 0
  const value = (s: Side) => alive(s.pokemon).reduce((sum, p) => sum + 0.5 + p.hp / p.maxhp, 0)
  return value(side) - value(side.foe)
}

/**
 * Chooses by trying options in copies of the battle: the usual choice, attacking only, and each
 * slot protecting. Each copy plays `settings.depth` turns with both sides on their habits, so misses, added
 * effects, speed order and next turn's consequences (a Speed Boost gained behind Protect) all count.
 * The option that leaves the best position on average wins; the usual choice wins ties.
 */
function plan(battle: Battle, side: Side): string {
  const req = side.activeRequest as { active?: ActiveRequest[] }
  if (!req.active) return choose(battle, side)
  const options = [...new Set([
    choose(battle, side),
    choose(battle, side, { attacksOnly: true }),
    choose(battle, side, { protect: 0 }),
    choose(battle, side, { protect: 1 }),
  ])]
  if (options.length === 1) return options[0]!
  const state = battle.toJSON()
  let best = { option: options[0]!, score: -Infinity }
  for (const option of options) {
    let total = 0
    for (let attempt = 0; attempt < settings.tries; attempt++) {
      const copy = Battle.fromJSON(state)
      // The copy is handed the real game's log array: give it its own, or tried turns end up in the replay.
      ;(copy as { log: string[] }).log = [...battle.log]
      // Different luck per try, the same for every option so they are compared fairly.
      for (let i = 0; i < attempt * 7; i++) copy.prng.random()
      const me = copy.sides[side.n]!
      const target = copy.turn + settings.depth
      let first = true
      for (let step = 0; !copy.ended && copy.turn < target && step < 12; step++) {
        advance(copy, s => (first && s === me && s.activeRequest === me.activeRequest && !(s.activeRequest as { forceSwitch?: unknown }).forceSwitch ? option : choose(copy, s)))
        first = false
      }
      total += standing(copy, me)
    }
    // The usual choice comes first, so a later option must be strictly better to replace it.
    if (total > best.score) best = { option, score: total }
  }
  return best.option
}

/** Choices the simulator refused since the module loaded. Tests keep this empty. */
export const refused: string[] = []

/** Plays one game. Returns 1 when `a` wins, 0 when `b` wins, 0.5 for a tie or a game that never ends. */
export function playGame(a: Member[], b: Member[], seed: number, debug?: (log: string[]) => void): number {
  const battle = new Battle({ formatid: FORMAT, seed: [seed, seed >>> 8, seed >>> 16, 1].map(x => x & 0xffff).join(',') as PRNGSeed })
  battle.setPlayer('p1', { name: 'a', team: a.map(toSet) })
  battle.setPlayer('p2', { name: 'b', team: b.map(toSet) })
  for (let step = 0; !battle.ended && step < 400; step++) {
    advance(
      battle,
      side => (settings.plan[side.id as 'p1' | 'p2'] ? plan(battle, side) : choose(battle, side)),
      (side, choice) => refused.push(`${side.choice.error} << ${choice}`),
    )
  }
  if (debug) debug(battle.log)
  return battle.winner === 'a' ? 1 : battle.winner === 'b' ? 0 : 0.5
}

/** A team can be simulated once every member has a move. */
export const playable = (team: Member[]) => team.length > 0 && team.every(m => m.moves.length > 0)

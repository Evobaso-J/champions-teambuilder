// Plays Champions doubles games between two teams with the Pokémon Showdown simulator.
// Both sides are driven by the same bot, so a win rate compares teams, not players. The bot
// weighs damage against what real players do with each Pokémon (shared/playbook.json), or, when
// asked to, picks moves with the model of shared/policy.ts (shared/policy.json,
// with this regulation's pick and switch rates in shared/habits.json).
// This file pulls in the whole simulator: load it with a dynamic import.
// The rule takes policy.json for policy.ts, and its fix would merge the two imports.
/* eslint-disable import/no-duplicates */
import { Battle } from '@pkmn/sim'
import type { PRNGSeed } from '@pkmn/sim'
import { Field, Move, Pokemon, calculate, toID } from '@smogon/calc'
import { arrangements, odds } from './bring'
import type { BringModel } from './bring'
import { gen } from './dex'
import type { Member } from './dex'
import { FEATURES, countActive, edge, noFeatures, outspeeds, statusFeature, vector } from './positions'
import type { Features, Weights } from './positions'
import { barred, features as optionFeatures, moveOptions, pairFeatures, switchFeatures } from './policy'
import type { Active, Habits as PickRates, Half, Option, PairFeature, PolicyFeature, Position, SwitchFeature, Team } from './policy'
import { FORMAT, SINGLE_TARGET, dex, TERRAIN, WEATHER, calcName } from './showdown'
import weightsJson from './weights.json'
import playbookJson from './playbook.json'
import policyJson from './policy.json'
import habitsJson from './habits.json'
import bringJson from './bring.json'

type Sim = Battle['sides'][number]['pokemon'][number]
type Side = Battle['sides'][number]

const IVS = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }
const toSet = (m: Member) => ({
  name: m.species, species: m.species, item: m.item, ability: m.ability, nature: m.nature,
  moves: m.moves, level: 50, gender: '', evs: m.sp, ivs: IVS,
})

/**
 * Estimates already made, by everything the estimate reads. The planner asks for the same ones over and
 * over while it tries its options, and the calculator took almost half of a game's time.
 */
const estimates = new Map<string, number>()
/**
 * Everything `damage()` reads of a Pokémon. Of its HP that is whether they are full (Multiscale, Gale Wings) and
 * whether a third or less is left (Overgrow and the like): the exact HP change almost every turn and would make
 * nearly every estimate a new one.
 */
const seen = (p: Sim) => [p.canMegaEvo || '', p.species.id, p.item, p.ability, p.set.nature, Object.values(p.set.evs ?? {}).join(),
  Object.values(p.boosts).join(), p.hp === p.maxhp, 3 * p.hp <= p.maxhp, p.maxhp, p.status].join('|')
/** The moves whose damage follows the exact HP of their user, and of their target. */
const USER_HP = ['dragonenergy', 'eruption', 'waterspout', 'flail', 'reversal', 'finalgambit', 'painsplit']
const TARGET_HP = ['crushgrip', 'hardpress', 'painsplit']
// shortcut: Friend Guard is the only ability of the regulation that changes a partner's damage,
// add Power Spot, Battery and Steely Spirit when a regulation brings their holders.
const guarded = (p: Sim) => p.isActive && p.side.active.some(a => a && a !== p && !a.fainted && a.ability === 'friendguard')
const SCREENS = ['reflect', 'lightscreen', 'auroraveil']

/** Abilities that stop the foes' priority moves, aimed at their holder or at its partner. */
const PRIORITY_BLOCKS = ['armortail', 'queenlymajesty', 'dazzling']
/** Whether a foe's ability stops this move at `target`. The calculator only reads the target's own, and misses the partner's. */
// shortcut: Mold Breaker is the only ability read that ignores these, add Teravolt and Turboblaze when a regulation brings their holders.
const stopped = (user: Sim, target: Sim, priority: number) => priority > 0 && user.side !== target.side && user.ability !== 'moldbreaker'
  && target.side.active.some(p => p && !p.fainted && PRIORITY_BLOCKS.includes(p.ability))

/** Average damage of `move` as a fraction of the defender's full HP, from the current battle state. */
export function damage(battle: Battle, attacker: Sim, defender: Sim, move: string): number {
  if (stopped(attacker, defender, priorityOf(battle, attacker, move))) return 0
  const screens = SCREENS.map(screen => Number(!!defender.side.sideConditions[screen])).join('')
  const id = toID(move)
  const hp = `${USER_HP.includes(id) ? attacker.hp : ''}/${TARGET_HP.includes(id) ? defender.hp : ''}`
  // The allies that have fainted count for Supreme Overlord and Last Respects alone.
  // shortcut: the ability is the one it has now, not its Mega's, read that one if a Mega ever gets Supreme Overlord.
  const fainted = attacker.ability === 'supremeoverlord' || id === 'lastrespects' ? attacker.side.totalFainted : ''
  const key = `${seen(attacker)}>${seen(defender)}|${guarded(defender)}|${screens}>${move}|${hp}|${fainted}|${battle.field.weather}|${battle.field.terrain}`
  let estimate = estimates.get(key)
  if (estimate === undefined) {
    // A long run of games would otherwise keep every state it ever met.
    if (estimates.size >= 200_000) estimates.clear()
    estimates.set(key, estimate = calculated(battle, attacker, defender, move))
  }
  return estimate
}

/**
 * A move's priority from this user now: Grassy Glide gains one on Grassy Terrain when its user is on the ground,
 * a status move with Prankster, a Flying move with Gale Wings at full HP.
 */
function priorityOf(battle: Battle, user: Sim, name: string) {
  const move = battle.dex.moves.get(name)
  return move.priority + Number((move.id === 'grassyglide' && battle.field.isTerrain('grassyterrain') && !!user.isGrounded())
    || (user.ability === 'prankster' && move.category === 'Status')
    || (user.ability === 'galewings' && move.type === 'Flying' && user.hp === user.maxhp))
}

function calculated(battle: Battle, attacker: Sim, defender: Sim, move: string): number {
  const mon = (p: Sim) => {
    // A Pokémon that can still Mega Evolve is rated as its Mega: that is how it will fight.
    const mega = p.canMegaEvo ? battle.dex.species.get(p.canMegaEvo) : null
    return new Pokemon(gen, calcName(mega ?? p.species), {
      level: 50, item: p.item ? p.getItem().name : undefined, ability: mega?.abilities[0] ?? p.getAbility().name,
      nature: p.set.nature, evs: p.set.evs, boosts: p.boosts, curHP: p.hp,
      // A burn halves physical hits, and Guts or Facade turn a status condition into power.
      status: p.status as 'brn' | '',
      // Supreme Overlord grows with the allies that have fainted.
      alliesFainted: p.side.totalFainted,
    })
  }
  try {
    const field = new Field({
      gameType: 'Doubles',
      weather: WEATHER[battle.field.weather as keyof typeof WEATHER],
      terrain: TERRAIN[battle.field.terrain as keyof typeof TERRAIN],
      defenderSide: {
        isReflect: !!defender.side.sideConditions.reflect,
        isLightScreen: !!defender.side.sideConditions.lightscreen,
        isAuroraVeil: !!defender.side.sideConditions.auroraveil,
        isFriendGuard: guarded(defender),
      },
    })
    const overrides = {
      // The calculator does not know Grassy Glide's: without it the move goes through Armor Tail.
      priority: priorityOf(battle, attacker, move),
      // The calculator rates Last Respects at its base power: it gains 50 for every ally that has fainted.
      ...toID(move) === 'lastrespects' && { basePower: 50 * (1 + attacker.side.totalFainted) },
    }
    const [lo, hi] = calculate(gen, mon(attacker), mon(defender), new Move(gen, move, { overrides }), field).range()
    return (lo + hi) / 2 / defender.maxhp
  }
  catch {
    // The calculator and the simulator are released separately: a Pokémon only one of them knows counts as no damage.
    return 0
  }
}

/** Moves whose power falls with their user's HP. */
const FADING = ['dragonenergy', 'eruption', 'waterspout']
/** Moves that draw the foes' single-target moves to their user. */
const REDIRECT = ['followme', 'ragepowder']
/** Moves worth as much as what the partner does with the turn: their user picks after its partner. */
const FOLLOWS = [...REDIRECT, 'helpinghand', 'fakeout']
const attacks = (p: Sim) => p.moves.filter(id => p.battle.dex.moves.get(id).category !== 'Status')
/** The strongest hit `attacker` has into `defender`, as a fraction of its full HP. */
const bestDamage = (battle: Battle, attacker: Sim, defender: Sim) =>
  Math.max(0, ...attacks(attacker).map(id => damage(battle, attacker, defender, id)))

const alive = (list: Sim[]) => list.filter(p => p && !p.fainted)

interface Habits { bring: number, lead: number, switch: number, first: Record<string, number>, later: Record<string, number> }
/** How real players use each Pokémon, measured on replays by scripts/playbook.mjs. */
const playbook: { switch: number, species: Record<string, Habits>, moves: Record<string, number[]> } = playbookJson
/** The model of which move players pick, written by `pnpm policy --save`. */
const model = policyJson as unknown as {
  weights: Record<PolicyFeature, number>
  /** For two Pokémon picking together: their own weights and what the pair does. */
  pair: { weights: Record<PolicyFeature, number>, together: Record<PairFeature, number> }
  /** The model with switches among the options, written by `pnpm policy --switch --save`. */
  switch: { weights: Record<PolicyFeature | SwitchFeature, number> }
}
/** How often each species picks each move, as the model counted it in this regulation. */
const pickRates: PickRates = habitsJson.habits
/** How often each species switches out, as `switchFeatures` reads it. */
const switchRates: Record<string, number> = habitsJson.switchHabits
/** `off`: the bot's own rules. `best`: the model's likeliest option. `sample`: one drawn with the model's odds. */
export type PolicyMode = 'off' | 'sample' | 'best'
export type GuideMode = 'off' | 'candidates' | 'opponent' | 'on' | 'random' | 'switch' | 'habits'
/**
 * Switches to measure what each part of the bot changes.
 * `playbook` off: it plays on damage alone. `plan` per side: `none` plays on habits without looking
 * ahead, `few` tries four options, `all` tries every move.
 * `policy` per side: who picks the move and its target.
 * `guide` per side: where the planner asks the model. `candidates`: it also tries the likeliest moves together.
 * `opponent`: it supposes both sides play the likeliest move while it looks ahead. `on`: both.
 * `random`: as `candidates` with the three moves drawn blind, a control to measure what the model adds.
 * `switch`: as `candidates`, and per slot it also tries switching to the Pokémon the switch model finds likeliest.
 * `habits`: as `switch`, and it always tries the likeliest status move and never a second stalling move in a row.
 * Closer to how people play (pnpm blunders) but not stronger: 48.1% of 1000 against `switch`.
 * `switchOdds`: `switch` offers that only when the model's p(switch) for the slot is at least this.
 * `depth` per side is how many turns the planner plays ahead, `tries` how often it tries each option with different luck.
 * `bring` per side: who picks the four of six and the two leads. `model`: drawn with the odds of shared/bring.json
 * (`pnpm bring`). `habits`: by how often players bring and lead each Pokémon, and by the matchup.
 */
export const settings = {
  playbook: true,
  // The site plays on habits alone. The planner wins duels (`all` beats `few` in 66.9% of 1000), but a stronger bot
  // does not call real matches better, and the games it costs do: on 981 tournament matches the habits over 400 games
  // reach AUC 0.616 and Brier 0.240 in less time than `few` takes for 10 (0.591 and 0.253).
  plan: { p1: 'none', p2: 'none' } as Record<'p1' | 'p2', 'none' | 'few' | 'all'>,
  policy: { p1: 'off', p2: 'off' } as Record<'p1' | 'p2', PolicyMode>,
  // `switch` is level with `candidates` in duels (50.2% of 1000, with the learned judge): kept because players do switch.
  guide: { p1: 'switch', p2: 'switch' } as Record<'p1' | 'p2', GuideMode>,
  switchOdds: 0,
  depth: { p1: 2, p2: 2 } as Record<'p1' | 'p2', number>,
  tries: 3,
  bring: { p1: 'model', p2: 'model' } as Record<'p1' | 'p2', 'model' | 'habits'>,
  /** A side's four as positions in its team, the two leads first: it plays that arrangement instead of drawing one. */
  four: {} as Partial<Record<'p1' | 'p2', number[]>>,
  /** What each term of `standing()` is worth, in HP bars. */
  weights: weightsJson as Weights,
  /** Other weights for one side only, to duel two judges. */
  weightsBy: {} as Partial<Record<'p1' | 'p2', Weights>>,
}

const habits = (p: Sim) => (settings.playbook ? playbook.species[p.set.species] : undefined)
/**
 * How often players pick this move when the Pokémon has it, on its first turn out or later.
 * Falls back to the move's rate across all Pokémon; undefined when replays say too little.
 */
function habit(p: Sim, move: string, first = p.activeMoveActions === 0): number | undefined {
  if (!settings.playbook) return undefined
  return habits(p)?.[first ? 'first' : 'later'][move] ?? playbook.moves[move]?.[first ? 0 : 1]
}

/** How well `p` trades with these foes: what it deals minus half of what it takes. */
const matchup = (battle: Battle, p: Sim, foes: Sim[]) =>
  foes.reduce((sum, f) => sum + bestDamage(battle, p, f) - bestDamage(battle, f, p) / 2, 0)

const teamMembers = (side: Side): Member[] => side.pokemon.map(({ set }) => ({
  species: set.species, item: set.item, ability: set.ability, moves: set.moves, nature: set.nature, sp: set.evs,
}))

// A script plays many games with the same two teams, and the odds take hundreds of damage calculations.
const oddsCache = new Map<string, number[]>()
function bringOdds(six: Member[], foes: Member[]) {
  const key = JSON.stringify([six, foes])
  let p = oddsCache.get(key)
  if (!p) {
    if (oddsCache.size >= 50) oddsCache.clear()
    oddsCache.set(key, p = odds(six, foes, bringJson as BringModel))
  }
  return p
}

/** One arrangement drawn with the model's odds. */
function drawArrangement(battle: Battle, side: Side): string {
  const p = bringOdds(teamMembers(side), teamMembers(side.foe))
  let left = battle.prng.random()
  let o = 0
  while (o < p.length - 1 && (left -= p[o]!) >= 0) o++
  const { lead, back } = arrangements[o]!
  return `team ${[...lead, ...back].map(i => i + 1).join('')}`
}

/** The team preview choice: the two leads first, then the two behind them. */
export function pickTeam(battle: Battle, side: Side): string {
  const forced = settings.four[side.id as 'p1' | 'p2']
  if (forced) return `team ${forced.map(i => i + 1).join('')}`
  if (settings.bring[side.id as 'p1' | 'p2'] === 'model' && side.pokemon.length === 6) return drawArrangement(battle, side)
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

/**
 * How well a bench Pokémon would trade with the foes once it is in. Intimidate takes a third off their physical hits.
 * shortcut: a foe counts as physical by its higher attacking stat, and abilities that stop Intimidate are not read;
 * upgrade if the bench ranking is ever measured against the foe's actual best move.
 */
function entry(battle: Battle, p: Sim, foes: Sim[]): number {
  if (p.ability !== 'intimidate') return matchup(battle, p, foes)
  return foes.reduce((sum, f) =>
    sum + bestDamage(battle, p, f) - bestDamage(battle, f, p) * (f.storedStats.atk > f.storedStats.spa ? 2 / 3 : 1) / 2, 0)
}

/** Bench Pokémon ranked by how well they would trade with the foes on the field. */
export const bench = (battle: Battle, side: Side, taken: Set<Sim>) =>
  alive(side.pokemon).filter(p => !p.isActive && !taken.has(p))
    .map(p => ({ p, score: entry(battle, p, alive(side.foe.active)) }))
    .sort((a, b) => b.score - a.score)

/** A status move from `me` that this foe is certain to shrug off. */
export const shrugsOff = (me: Sim, f: Sim, move: ReturnType<typeof dex.moves.get>) =>
  f.ability === 'goodasgold'
  || stopped(me, f, priorityOf(me.battle, me, move.id))
  || (me.ability === 'prankster' && f.hasType('Dark'))
  || (!!move.flags.powder && (f.hasType('Grass') || f.ability === 'overcoat' || f.item === 'safetygoggles'))
  || (!!move.status && !f.runStatusImmunity(move.status))
  || (move.ignoreImmunity === false && !f.runImmunity(move.type))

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

/** A Pokémon of the battle as shared/policy.ts reads one; `slot` is '' on the bench. */
function activeOf(p: Sim, slot: string): Active {
  return {
    // The base forme changes only for good (Mega, Palafin), which is what a replay shows as the species.
    species: p.baseSpecies.name,
    base: p.set.species,
    nick: p.name,
    slot,
    item: p.item ? p.getItem().name : '',
    // A Pokémon on the bench is held to nothing.
    barred: slot
      ? barred({ item: p.item ? p.getItem().name : '', moves: p.set.moves }, {
          locked: p.volatiles.choicelock?.move ?? '',
          encore: p.volatiles.encore?.move ?? '',
          disabled: p.volatiles.disable?.move ?? '',
          taunted: !!p.volatiles.taunt,
        })
      : [],
    ability: p.getAbility().name,
    nature: p.set.nature,
    sp: p.set.evs,
    moves: p.set.moves,
    hp: p.hp / p.maxhp,
    status: p.status,
    boosts: Object.fromEntries(Object.entries(p.boosts).filter(([, n]) => n !== 0)),
    firstTurn: p.activeMoveActions === 0,
    // shortcut: a stalling move that failed does not count here, unlike in a replay, track the move if `protectAgain` matters.
    stalled: !!p.volatiles.stall,
    // Fake Out only works as the first action, so it was the previous turn's if there has been just that one.
    fakedOut: p.lastMove?.id === 'fakeout' && p.activeMoveActions === 1,
    // The simulator forgets it on a switch.
    last: p.lastMove?.id ?? '',
  }
}

/** The position `side` sees, as shared/policy.ts reads it from a replay: only Pokémon already shown are on the bench. */
export function positionOf(battle: Battle, side: Side): Position {
  const team = (s: Side): Team => ({
    active: s.active.flatMap((p, i) => (p && !p.fainted ? [activeOf(p, 'ab'[i]!)] : [])),
    bench: alive(s.pokemon).filter(p => !p.isActive && p.previouslySwitchedIn).map(p => activeOf(p, '')),
    conditions: new Set(Object.keys(s.sideConditions)),
    megaUsed: s.pokemon.some(p => p.baseSpecies.isMega),
    fainted: s.pokemon.filter(p => p.fainted).length,
    lostLast: !!s.faintedLastTurn,
  })
  return {
    own: team(side),
    foe: team(side.foe),
    turn: battle.turn,
    weather: battle.field.weather,
    terrain: battle.field.terrain,
    trickRoom: !!battle.field.pseudoWeather.trickroom,
  }
}

const weigh = <K extends string>(x: Record<K, number>, weights: Record<K, number>) =>
  Object.entries<number>(x).reduce((sum, [k, v]) => sum + v * weights[k as K], 0)

interface Candidate extends Half { n: number, target: string }

/** What the model can choose from for one Pokémon. Undefined when there is nothing for it to decide. */
function policyOptions(battle: Battle, side: Side, me: Sim, req: ActiveRequest, attacksOnly = false): Candidate[] | undefined {
  const usable = req.moves.filter(m => !m.disabled && m.pp !== 0)
  if (usable.length < 2) return
  const position = positionOf(battle, side)
  const i = side.active.indexOf(me)
  const actor = position.own.active.find(a => a.slot === 'ab'[i])!
  const options = moveOptions(position, actor).flatMap((option) => {
    const n = req.moves.findIndex(m => m.id === toID(option.move))
    const m = req.moves[n]
    if (!m || !usable.includes(m) || (attacksOnly && dex.moves.get(m.id).category === 'Status')) return []
    return [{ option, n, target: m.target, x: optionFeatures(position, actor, option, pickRates) }]
  })
  if (options.length) return options
}

/** The likeliest of the scored entries, or with `sample` one drawn with the model's odds. */
function draw<T extends { score: number }>(battle: Battle, scored: T[], mode: PolicyMode): T {
  const top = scored.reduce((a, b) => (b.score > a.score ? b : a))
  if (mode !== 'sample') return top
  const odds = scored.map(o => Math.exp(o.score - top.score))
  let left = battle.prng.random() * odds.reduce((sum, v) => sum + v, 0)
  return scored[odds.findIndex(v => (left -= v) < 0)] ?? top
}

/** One choice per list of candidates: a lone Pokémon picks by itself, two pick as a pair. */
function policyPick(battle: Battle, [one, two]: Candidate[][], mode: PolicyMode): Candidate[] {
  if (!two) return [draw(battle, one!.map(c => ({ c, score: weigh(c.x, model.weights) })), mode).c]
  const { weights, together } = model.pair
  const second = two.map(b => ({ b, score: weigh(b.x, weights) }))
  const pairs = one!.flatMap((a) => {
    const score = weigh(a.x, weights)
    return second.map(o => ({ picks: [a, o.b], score: score + o.score + weigh(pairFeatures(a, o.b), together) }))
  })
  return draw(battle, pairs, mode).picks
}

/** The candidate of the Pokémon in slot `i` as the simulator's choice. */
function policyChoice(i: number, pick: Candidate): string {
  // The partner's slot is named even when it is empty; a healing move aimed at one Pokémon goes there.
  const partner = -(2 - i)
  let at: number | undefined
  if (SINGLE_TARGET.includes(pick.target)) at = pick.option.target ? 'ab'.indexOf(pick.option.target.slot) + 1 : partner
  else if (pick.target === 'adjacentAlly') at = partner
  else if (pick.target === 'adjacentAllyOrSelf') at = -(i + 1)
  return `move ${pick.n + 1}${at === undefined ? '' : ` ${at}`}`
}

/** Every option the model scores for `me`, as a choice. Empty when there is nothing for it to decide. */
function modelOptions(battle: Battle, side: Side, me: Sim, req: ActiveRequest): { choice: string, score: number }[] {
  const i = side.active.indexOf(me)
  return (policyOptions(battle, side, me, req) ?? []).map(c => ({ choice: policyChoice(i, c), score: weigh(c.x, model.weights) }))
}

/**
 * The usual choice with one Pokémon using the status move the model finds likeliest instead. A status
 * move pays off later than the planner looks, so it is rarely among the likeliest three: this way it is always tried.
 */
function statusChoices(battle: Battle, side: Side, req: ActiveRequest[], usual: string): string[] {
  const parts = usual.split(', ')
  return parts.flatMap((part, i) => {
    if (!part.startsWith('move ')) return []
    const status = (policyOptions(battle, side, side.active[i]!, req[i]!) ?? []).filter((c) => {
      const move = dex.moves.get(c.option.move)
      return move.category === 'Status' && !move.stallingMove
    })
    if (!status.length) return []
    const top = status.reduce((a, b) => (weigh(b.x, model.weights) > weigh(a.x, model.weights) ? b : a))
    const choice = policyChoice(i, top) + (part.endsWith(' mega') ? ' mega' : '')
    return choice === part ? [] : [parts.map((p, k) => (k === i ? choice : p)).join(', ')]
  })
}

/**
 * The planner's extra choices: the three likeliest moves of each Pokémon that `usual` has moving,
 * in every combination, likeliest first. A switch or a Pokémon the model does not cover stays as in `usual`.
 */
function modelChoices(battle: Battle, side: Side, req: ActiveRequest[], usual: string, blind: boolean): string[] {
  // A copy of the battle's PRNG: repeatable, and the game's own stream is not moved.
  const shuffler = blind ? battle.prng.clone() : undefined
  let joint = [{ parts: [] as string[], score: 0 }]
  usual.split(', ').forEach((part, i) => {
    const suffix = part.endsWith(' mega') ? ' mega' : ''
    const all = part.startsWith('move ') ? modelOptions(battle, side, side.active[i]!, req[i]!) : []
    if (shuffler) shuffler.shuffle(all)
    else all.sort((a, b) => b.score - a.score)
    const top = all.slice(0, 3)
    const options = top.length ? top.map(o => ({ choice: o.choice + suffix, score: o.score })) : [{ choice: part, score: 0 }]
    // Adding scores orders the combinations as multiplying each slot's probabilities would.
    joint = joint.flatMap(j => options.map(o => ({ parts: [...j.parts, o.choice], score: j.score + o.score })))
  })
  return joint.sort((a, b) => b.score - a.score).map(j => j.parts.join(', '))
}

/**
 * The switches the model weighs for `side`: every Pokémon it has waiting, not only those already shown.
 * One that was on the field is the object in `position.own.bench`: that is how `switchInNew` tells them apart.
 */
export function switchOptions(side: Side, position: Position): Option[] {
  return alive(side.pokemon).filter(p => !p.isActive)
    .map(p => ({ move: '', switchTo: position.own.bench.find(a => a.base === p.set.species) ?? activeOf(p, '') }))
}

/** The planner's extra switches: per slot that `usual` has moving, the model's likeliest incoming Pokémon. */
function switchChoices(battle: Battle, side: Side, req: ActiveRequest[], usual: string): string[] {
  const parts = usual.split(', ')
  const position = positionOf(battle, side)
  const incoming = switchOptions(side, position)
  if (!incoming.length) return []
  return parts.flatMap((part, i) => {
    if (!part.startsWith('move ') || req[i]!.trapped || req[i]!.maybeTrapped) return []
    const actor = position.own.active.find(a => a.slot === 'ab'[i])!
    // The rows of scripts/policy-rows.ts: what a move or a switch does not have is 0.
    const odds = (x: Partial<typeof model.switch.weights>) => Math.exp(weigh(x as typeof model.switch.weights, model.switch.weights))
    const stay = moveOptions(position, actor).reduce((sum, o) => sum + odds(optionFeatures(position, actor, o, pickRates)), 0)
    const switches = incoming.map(o => ({ o, odds: odds(switchFeatures(position, actor, o, switchRates)) }))
    const leave = switches.reduce((sum, s) => sum + s.odds, 0)
    if (leave / (stay + leave) < settings.switchOdds) return []
    const { base } = switches.reduce((a, b) => (b.odds > a.odds ? b : a)).o.switchTo!
    const choice = `switch ${side.pokemon.findIndex(p => p.set.species === base) + 1}`
    // Two Pokémon cannot switch to the same teammate.
    return parts.includes(choice) ? [] : [parts.map((p, k) => (k === i ? choice : p)).join(', ')]
  })
}

/**
 * Picks one move for an active Pokémon. `planned` holds the damage its partner already aimed at each foe.
 * `partner` is the move its partner picked this turn: '' when it switches out, undefined when it picks after `me`.
 */
export function pickMove(battle: Battle, side: Side, me: Sim, req: ActiveRequest, planned: Map<Sim, number>, attacksOnly = false, partner?: string): string {
  const foes = alive(side.foe.active)
  const ally = alive(side.active).find(p => p !== me)
  const mate = partner ? battle.dex.moves.get(partner) : undefined
  // A turn of the partner's worth covering: it sets something up, or fires a move that every hit taken first weakens.
  const covered = !!mate && (mate.category === 'Status' ? !mate.stallingMove && !REDIRECT.includes(mate.id) : FADING.includes(mate.id))
  const hpOf = (p: Sim) => p.hp / p.maxhp
  const threatened = (p: Sim) => foes.some(f => bestDamage(battle, f, p) >= hpOf(p))
  const left = (t: Sim) => Math.max(0, t.hp / t.maxhp - (planned.get(t) ?? 0))
  const loc = (t: Sim) => side.foe.active.indexOf(t) + 1
  // What a hit is worth: the HP it removes, plus a bonus for the knock-out.
  const worth = (t: Sim, dmg: number, hp = left(t)) => Math.min(dmg, hp) + (hp > 0 && dmg >= hp ? 0.3 : 0)
  // What a foe is about to deal with these moves: its hardest hit into each Pokémon here, summed for moves that hit both.
  const due = (f: Sim, ids: string[], both: boolean) => {
    const hits = alive(side.active).map(p => Math.min(p.hp / p.maxhp, Math.max(0, ...ids.map(id => damage(battle, f, p, id)))))
    return both ? hits.reduce((sum, v) => sum + v, 0) : Math.max(0, ...hits)
  }
  /**
   * What a hit saves when it lands before the foe moves, by priority or by Speed: a knock-out saves the foe's hardest
   * hit, and a hit short of one takes its share of HP off a move that weakens with them. Without it the bot used
   * priority moves half as often as people, and a Regidrago with no Psychic Terrain to stop them went unpunished.
   */
  const saved = (t: Sim, dmg: number, priority: number, by = me, hp = left(t)) => {
    if (!hp || dmg <= 0 || priority < 0 || (!priority && by.getActionSpeed() <= t.getActionSpeed())) return 0
    if (dmg >= hp) return due(t, attacks(t), false)
    return due(t, attacks(t).filter(id => FADING.includes(id)), true) * dmg / (t.hp / t.maxhp)
  }
  /** The foe the partner's hit is due to knock out, and the one beside it. */
  const claimed = ally && mate ? foes.find(f => planned.has(f) && !left(f)) : undefined
  const beside = foes.find(f => f !== claimed)
  /**
   * What aiming at the claimed foe too is worth: whichever hit comes after the knock-out lands on the foe beside it.
   * Behind the partner that hit is this one, and it is still there for the claimed foe when the partner misses. Ahead of
   * the partner a knock-out sends the partner's hit next door, and saves what the foe would do before the partner moves.
   */
  const doubled = (id: string, dmg: number, priority: number) => {
    const [theirs, hp] = [priorityOf(battle, ally!, mate!.id), hpOf(claimed!)]
    const next = (by: Sim, move: string, first: number) => {
      if (!beside) return 0
      const hit = damage(battle, by, beside, move)
      return worth(beside, hit) + saved(beside, hit, first, by)
    }
    if (priority < theirs || (priority === theirs && me.getActionSpeed() <= ally!.getActionSpeed())) {
      const lands = mate!.accuracy === true ? 1 : mate!.accuracy / 100
      return lands * next(me, id, priority) + (1 - lands) * (worth(claimed!, dmg, hp) + saved(claimed!, dmg, priority, me, hp))
    }
    if (dmg < hp) return 0
    return next(ally!, mate!.id, theirs) + saved(claimed!, dmg, priority, me, hp) - saved(claimed!, planned.get(claimed!)!, theirs, ally, hp)
  }
  const mySpeed = alive(side.pokemon).reduce((s, p) => s + p.storedStats.spe, 0) / alive(side.pokemon).length
  const foeSpeed = alive(side.foe.pokemon).reduce((s, p) => s + p.storedStats.spe, 0) / alive(side.foe.pokemon).length

  // Status moves are not scored against attacks: each one is played as often as players play it.
  // One draw for all of them: a Pokémon plays one move a turn, so their rates are shares of the same turn.
  const draw = battle.prng.random()
  let share = 0
  const played = (rate: number) => draw >= share && draw < (share += rate)
  // Encore pays most on a foe that just used a status move.
  const encorable = (f: Sim) => !!f.lastMove && f.lastMove.category === 'Status' && !f.volatiles.encore
  // How much more often than their rate players use a status move here: Encore with such a foe in front,
  // a move that raises the user's stats when no foe can knock it out rather than when one can (22% against 10%).
  const often = (move: ReturnType<typeof dex.moves.get>) => {
    if (move.id === 'encore') return foes.some(encorable) ? 2.5 : 1
    return move.target === 'self' && move.boosts ? (threatened(me) ? 0.75 : 1.25) : 1
  }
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
    // Strength Sap heals its user off a foe: it is aimed like any other move.
    const mends = !!move.flags.heal && m.id !== 'strengthsap'
    if (move.category === 'Status') {
      if (status || attacksOnly) return
      if (move.stallingMove) {
        // Protect, by the share of its HP the foes' hardest hit takes: players use it at 31% of the turns a foe can
        // knock the Pokémon out, 16% when one takes over half of what is left, 8% otherwise (600 ladder games).
        // More often in front of a Fake Out that would cost the turn anyway.
        const danger = Math.max(0, ...foes.map(f => bestDamage(battle, f, me))) / hpOf(me)
        const flinch = foes.some(f => f.activeMoveActions === 0 && f.moves.includes('fakeout'))
        if (!me.volatiles.stall && played((usual ?? 0.2) * (danger >= 1 ? 1.05 : danger > 0.5 ? 0.68 : 0.33) * (flinch ? 1.3 : 1))) status = `move ${n}`
      }
      // Players' later rates for what is set up once include the turns it was already up. Trick Room is set as
      // often late as on the first turn out when it is not: at 40% of the turns it would help.
      else if (m.id === 'trickroom') {
        if (!battle.field.pseudoWeather.trickroom && mySpeed < foeSpeed && played((habit(me, move.name, true) ?? 0.4) * 1.4)) status = `move ${n}`
      }
      else if (m.id === 'tailwind') {
        // Worth a turn only when it lets one of this side's Pokémon outrun a foe it does not outrun now.
        // Players lead with it less than their first-turn rate says: 13% of the first turns of a game.
        // With a partner it lets outrun a foe on the field the same turn, to fire a move that weakens with its HP: 70%.
        const lifts = !!ally && ally.moves.some(id => FADING.includes(id)) && foes.some(f => ally.getActionSpeed() <= f.getActionSpeed() && 2 * ally.getActionSpeed() > f.getActionSpeed())
        const often = lifts ? 2.5 : me.activeMoveActions ? 1.6 : battle.turn === 1 ? 0.6 : 1.1
        const pace = side.foe.sideConditions.tailwind ? 2 : 1
        const gains = alive(side.pokemon).some(p => alive(side.foe.pokemon).some(f => p.storedStats.spe <= f.storedStats.spe * pace && 2 * p.storedStats.spe > f.storedStats.spe * pace))
        if (!side.sideConditions.tailwind && !battle.field.pseudoWeather.trickroom && gains && played((usual ?? 0.3) * often * (mySpeed < foeSpeed ? 1.2 : 0.85))) status = `move ${n}`
      }
      else if (REDIRECT.includes(m.id)) {
        // Redirection is for the partner: none when it is not there, leaves or protects itself. Players pair it with
        // the partner's set-up or its big hit, and use it less on a turn that has nothing to cover.
        const exposed = ally && partner !== '' && !mate?.stallingMove
        if (exposed && played((usual ?? 0.3) * (covered ? 2 : threatened(ally) ? 1 : 0.5))) status = `move ${n}`
      }
      else if (m.id === 'helpinghand') {
        // Only behind an attack. Players' rate is over all turns, the partner attacks on about two in three.
        if (ally && (mate ? mate.category !== 'Status' : partner === undefined) && usual !== undefined && played(usual * 0.6)) status = `move ${n} -${side.active.indexOf(ally) + 1}`
      }
      // Other status moves: unless what they set up is already there.
      else if (usual !== undefined && played(SCREENS.includes(m.id) && battle.turn > 1 ? 2.3 * (habit(me, move.name, false) ?? 0) : usual * often(move)) && !(
        (move.sideCondition && side.sideConditions[move.sideCondition])
        || (move.pseudoWeather && battle.field.pseudoWeather[move.pseudoWeather])
        || (move.weather && battle.field.weather === move.weather)
        || (move.terrain && battle.field.terrain === move.terrain)
        || (move.target === 'self' && move.boosts && Object.keys(move.boosts).some(stat => me.boosts[stat as 'atk'] >= 2))
        || (m.id === 'wideguard' && !foes.some(f => attacks(f).some(id => ['allAdjacent', 'allAdjacentFoes'].includes(battle.dex.moves.get(id).target))))
        // Healing is for the hurt: the user, the partner when the move is aimed, or both.
        || (mends && (move.target === 'self' ? [me] : SINGLE_TARGET.includes(m.target) ? alive([ally!]) : alive(side.active)).every(p => hpOf(p) > 0.6))
      )) {
        if (SINGLE_TARGET.includes(m.target)) {
          // Aimed at the foe that hurts most; a status condition goes to one that has none yet, Encore to one that
          // has a move to repeat (a status move first), Taunt to one that has status moves left to lose.
          // None of them at a foe the partner is about to knock out; a burn first at a physical attacker, paralysis at a faster foe.
          const suits = (f: Sim) => Number(m.id === 'encore' ? encorable(f)
            : move.status === 'brn' ? f.storedStats.atk > f.storedStats.spa
              : move.status === 'par' && f.getActionSpeed() > me.getActionSpeed())
          const target = foes.filter(f => (!move.status || !f.status) && !shrugsOff(me, f, move) && left(f) > 0
            && (m.id !== 'encore' || (f.lastMove && !f.volatiles.encore))
            && (m.id !== 'taunt' || (!f.volatiles.taunt && f.moves.some(id => battle.dex.moves.get(id).category === 'Status'))))
            .sort((x, y) => suits(y) - suits(x) || bestDamage(battle, y, me) - bestDamage(battle, x, me))[0]
          if (mends) status = `move ${n} -${side.active.indexOf(ally!) + 1}`
          else if (target) status = `move ${n} ${loc(target)}`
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
    // The flinch: none when the hit does not land (a Ghost, Psychic Terrain, Armor Tail) or the foe ignores it.
    // Worth more when it buys the partner the turn it sets up in.
    const flinches = (f: Sim, dmg: number) => m.id === 'fakeout' && dmg > 0 && !['innerfocus', 'shielddust'].includes(f.ability) && f.item !== 'covertcloak'
    // A move that takes a turn to charge deals half its damage a turn.
    const charged = move.flags.charge && me.item !== 'powerherb' && !me.volatiles.twoturnmove
      && !(m.id === 'electroshot' && battle.field.isWeather(['raindance', 'primordialsea']))
      && !(m.id.startsWith('solar') && battle.field.isWeather(['sunnyday', 'desolateland']))
    // Damage decides between attacks; the move players favour gets up to twice the weight of one they avoid.
    const weight = (move.accuracy === true ? 1 : move.accuracy / 100) * (usual === undefined ? 0.75 : 0.5 + usual) * (charged ? 0.5 : 1)
    const priority = priorityOf(battle, me, m.id)
    const value = (f: Sim, dmg: number) => worth(f, dmg) + saved(f, dmg, priority)
    if (SINGLE_TARGET.includes(m.target)) {
      for (const f of foes) {
        const dmg = damage(battle, me, f, m.id)
        offer(`move ${n} ${loc(f)}`, (f === claimed ? doubled(m.id, dmg, priority) : value(f, dmg)) * weight + (flinches(f, dmg) ? (covered ? 0.9 : 0.5) : 0), f, dmg)
      }
    }
    else {
      let score = foes.reduce((sum, f) => sum + value(f, damage(battle, me, f, m.id)), 0)
      // Icy Wind and the like: the Speed they take is worth a hit when it turns the order around.
      if (move.secondary?.boosts?.spe && move.secondary.chance === 100 && !battle.field.pseudoWeather.trickroom
        && foes.some(f => alive(side.active).some(p => p.getActionSpeed() <= f.getActionSpeed() && 3 * p.getActionSpeed() > 2 * f.getActionSpeed()))) score += 0.45
      if (m.target === 'allAdjacent' && ally) score -= 1.5 * Math.min(damage(battle, me, ally, m.id), ally.hp / ally.maxhp)
      offer(`move ${n}`, score * weight)
    }
  })

  if (status) return status
  if (!best.choice) {
    // Nothing scored (only unused status moves, or a forced move): take the first move the simulator allows.
    const i = Math.max(0, req.moves.findIndex(m => !m.disabled))
    const target = SINGLE_TARGET.includes(req.moves[i]?.target ?? '') && foes[0] ? ` ${loc(foes[0])}` : ''
    // Locked into a move for the partner (an Encored Helping Hand): the simulator wants the partner's slot named even when it is empty.
    best.choice = req.moves[i]?.target === 'adjacentAlly' ? `move ${i + 1} -${2 - side.active.indexOf(me)}` : `move ${i + 1}${target}`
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
  if (!alive(side.pokemon).some(p => !p.isActive && !taken.has(p))) return
  const rate = habits(me)?.switch ?? playbook.switch
  // The draw comes first: on most turns it rules a switch out whatever the matchup, and rating the bench is the costly part.
  const draw = battle.prng.random()
  if (draw >= rate * 2.5) return
  const next = bench(battle, side, taken)[0]!
  // Regenerator gives a third of the HP back on the way out: a hurt holder gains by leaving even in an even trade.
  const better = next.score > matchup(battle, me, alive(side.foe.active))
    || (me.ability === 'regenerator' && me.hp < me.maxhp * 2 / 3)
  if (draw < rate * (better ? 2.5 : 0.3)) return next.p
}

/** A variation on the usual choice, for the planner to try: no status moves, or one slot protecting. */
interface Variation { attacksOnly?: boolean, protect?: number, policy?: PolicyMode }

function choose(battle: Battle, side: Side, vary: Variation = {}): string {
  const req = side.activeRequest as { teamPreview?: boolean, forceSwitch?: boolean[], active?: ActiveRequest[] }
  if (req.teamPreview) return pickTeam(battle, side)
  if (req.forceSwitch) return pickSwitches(battle, side, req.forceSwitch)
  const planned = new Map<Sim, number>()
  const incoming = new Set<Sim>()
  const mode = vary.policy ?? settings.policy[side.id as 'p1' | 'p2']
  // The slots the model moves: they are filled in last, so two can be chosen together.
  const learned: { i: number, suffix: string, options: Candidate[] }[] = []
  const actives = req.active ?? []
  const follows = (i: number) => !!actives[i]?.moves.some(m => FOLLOWS.includes(m.id))
  // A Pokémon whose moves serve its partner's picks second, knowing what the partner does.
  const order = follows(0) && !follows(1) && actives.length > 1 ? [1, 0] : actives.map((_, i) => i)
  // One Mega Evolution per game: the first Pokémon that can takes it.
  const megaSlot = actives.findIndex((active, i) => active.canMegaEvo && side.active[i] && !side.active[i].fainted)
  let partner: string | undefined
  const choices: string[] = []
  for (const i of order) choices[i] = pick(actives[i]!, i)
  function pick(active: ActiveRequest, i: number): string {
    const me = side.active[i]
    if (!me || me.fainted || me.volatiles.commanding) return 'pass'
    const evolve = megaSlot === i
    const suffix = evolve ? ' mega' : ''
    if (vary.protect === i) {
      const n = active.moves.findIndex(m => !m.disabled && m.pp !== 0 && battle.dex.moves.get(m.id).stallingMove)
      if (n >= 0 && !me.volatiles.stall) return `move ${n + 1}${suffix}`
    }
    // One switch a turn: people leave with both on 0.4% of the turns, and two draws on their own did so twice as often.
    const retreat = !vary.attacksOnly && !incoming.size && pickRetreat(battle, side, me, active, incoming)
    if (retreat) {
      incoming.add(retreat)
      partner = ''
      return `switch ${side.pokemon.indexOf(retreat) + 1}`
    }
    const options = mode !== 'off' && policyOptions(battle, side, me, active, vary.attacksOnly)
    if (options) {
      learned.push({ i, suffix, options })
      return ''
    }
    const choice = pickMove(battle, side, me, active, planned, vary.attacksOnly, partner)
    partner = active.moves[Number(choice.split(' ')[1]) - 1]?.id
    return choice + suffix
  }
  if (learned.length) {
    learned.sort((a, b) => a.i - b.i)
    const picks = policyPick(battle, learned.map(l => l.options), mode)
    for (const [k, { i, suffix }] of learned.entries()) choices[i] = policyChoice(i, picks[k]!) + suffix
  }
  return choices.join(', ')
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

/**
 * What `s` has in this position: HP and Pokémon left, plus what does not show in HP yet: stat stages,
 * status conditions, who moves first, Tailwind, screens, Trick Room, weather, terrain, items, the Mega still to come
 * and what holds a Pokémon back. Without those a set-up move would always look like a wasted turn.
 * `count()` in positions.ts must mean the same by each of them.
 */
export function features(battle: Battle, s: Side): Features {
  const speed = (s: Side) => alive(s.pokemon).reduce((sum, p) => sum + p.storedStats.spe, 0) / Math.max(1, alive(s.pokemon).length)
  const f = noFeatures()
  for (const p of alive(s.pokemon)) {
    f.alive++
    f.hp += p.hp / p.maxhp
    if (p.item) f.items++
    if (p.canMegaEvo) f.megaLeft = 1
    if (p.status) f[statusFeature(p.status, p.species.baseStats)]++
    // Stages only last while the Pokémon stays in, and matter most on the stat it attacks with.
    if (p.isActive) {
      // The simulator's own order: stages, Tailwind, paralysis, abilities and items, negated under Trick Room.
      f.onField++
      f.activeHp += p.hp / p.maxhp
      for (const t of alive(s.foe.active)) {
        f.first += outspeeds(p.getActionSpeed(), t.getActionSpeed())
        const hit = edge(p.types, t.types)
        f.matchup += Number(hit > 0)
        f.resisted += Number(hit < 0)
      }
      f.offence += Math.max(p.boosts.atk, p.boosts.spa)
      f.speed += p.boosts.spe
      f.bulk += p.boosts.def + p.boosts.spd
      countActive(f, {
        types: p.types,
        ability: p.ability,
        moves: p.set.moves,
        volatiles: p.volatiles,
        fresh: p.activeMoveActions === 0,
        stalled: !!p.volatiles.stall,
      }, battle.field.weather, battle.field.terrain)
    }
  }
  f.alone = Number(f.alive === 1)
  f.bestHp = Math.max(0, ...alive(s.pokemon).map(p => p.hp / p.maxhp))
  if (s.sideConditions.tailwind) f.tailwind = 1
  f.screen = ['reflect', 'lightscreen', 'auroraveil'].filter(screen => s.sideConditions[screen]).length
  // Trick Room helps the slower team.
  if (battle.field.pseudoWeather.trickroom && speed(s) < speed(s.foe)) f.trickRoom = 1
  if (f.tailwind) f.tailwindTurns = s.sideConditions.tailwind!.duration!
  if (f.trickRoom) f.trickRoomTurns = battle.field.pseudoWeather.trickroom!.duration!
  return f
}

/** How good the position is for `side`, in HP bars: the result when the game is over, otherwise its features against the foe's. */
function standing(battle: Battle, side: Side): number {
  // A win is worth more than any position: the learned weights can rate a lead at about 11.
  if (battle.ended) return battle.winner === side.name ? 20 : battle.winner ? -20 : 0
  const weights = settings.weightsBy[side.id as 'p1' | 'p2'] ?? settings.weights
  const value = (s: Side) => vector(features(battle, s)).reduce((sum, n, i) => sum + n * (weights[FEATURES[i]!] ?? 0), 0)
  return value(side) - value(side.foe)
}

/** Plays `option` for `side` in a copy of the battle, then `settings.depth` turns on habits, and rates the result. */
function tryOut(battle: Battle, side: Side, state: ReturnType<Battle['toJSON']>, option: string): number {
  let total = 0
  const vary: Variation = ['opponent', 'on'].includes(settings.guide[side.id as 'p1' | 'p2']) ? { policy: 'best' } : {}
  for (let attempt = 0; attempt < settings.tries; attempt++) {
    const copy = Battle.fromJSON(state)
    // The copy is handed the real game's log array: give it its own, or tried turns end up in the replay.
    ;(copy as { log: string[] }).log = [...battle.log]
    // Different luck per try, the same for every option so they are compared fairly.
    for (let i = 0; i < attempt * 7; i++) copy.prng.random()
    const me = copy.sides[side.n]!
    const target = copy.turn + settings.depth[side.id as 'p1' | 'p2']
    let first = true
    for (let step = 0; !copy.ended && copy.turn < target && step < 12; step++) {
      advance(copy, s => (first && s === me && !(s.activeRequest as { forceSwitch?: unknown }).forceSwitch ? option : choose(copy, s, vary)))
      first = false
    }
    total += standing(copy, me)
  }
  return total
}

/** Everything the Pokémon in slot `i` can do this turn: each usable move at each sensible target, and one switch. */
function slotOptions(battle: Battle, side: Side, i: number, req: ActiveRequest, suffix: string): string[] {
  const me = side.active[i]!
  const foes = alive(side.foe.active)
  const ally = alive(side.active).find(p => p !== me)
  const toAlly = ally ? ` -${side.active.indexOf(ally) + 1}` : ''
  const options: string[] = []
  req.moves.forEach((m, k) => {
    if (m.disabled || m.pp === 0) return
    const move = battle.dex.moves.get(m.id)
    // Two certain failures not worth a try: Fake Out after the first turn out, Protect twice in a row.
    if ((m.id === 'fakeout' && me.activeMoveActions > 0) || (move.stallingMove && me.volatiles.stall)) return
    const use = `move ${k + 1}`
    if (SINGLE_TARGET.includes(m.target)) {
      // A healing move goes to the partner; anything else is tried on each foe.
      if (move.category === 'Status' && move.flags.heal) {
        if (toAlly) options.push(use + toAlly + suffix)
      }
      else {
        for (const f of foes) options.push(`${use} ${side.foe.active.indexOf(f) + 1}${suffix}`)
      }
    }
    else if (m.target === 'adjacentAlly') {
      if (toAlly) options.push(use + toAlly + suffix)
    }
    else if (m.target === 'adjacentAllyOrSelf') {
      options.push(`${use} -${i + 1}${suffix}`)
    }
    else {
      options.push(use + suffix)
    }
  })
  const next = !req.trapped && !req.maybeTrapped && bench(battle, side, new Set())[0]
  if (next) options.push(`switch ${side.pokemon.indexOf(next.p) + 1}`)
  return options
}

/**
 * Chooses by trying options in copies of the battle. The simulator applies every move's real
 * effect, so the bot needs no rule per move: it sees what Tailwind, Taunt or Swords Dance lead to.
 * Each active Pokémon's options are tried in turn next to its partner's usual choice, then the
 * two best are tried together, and the choice that leaves the best position wins. The usual
 * choice wins ties. `few` is the older, cheaper planner: the usual choice, attacks only, and each slot protecting.
 */
function plan(battle: Battle, side: Side, mode: 'few' | 'all'): string {
  const req = side.activeRequest as { active?: ActiveRequest[] }
  const usual = choose(battle, side)
  if (!req.active) return usual
  const state = battle.toJSON()
  const scores = new Map<string, number>()
  const score = (option: string) => {
    if (!scores.has(option)) scores.set(option, tryOut(battle, side, state, option))
    return scores.get(option)!
  }
  const best = (options: string[]) => options.reduce((a, b) => (score(b) > score(a) ? b : a), usual)
  const guide = settings.guide[side.id as 'p1' | 'p2']
  let guided = ['candidates', 'on', 'random', 'switch', 'habits'].includes(guide)
    ? modelChoices(battle, side, req.active, usual, guide === 'random')
    : []
  if (guide === 'habits') {
    // A second stalling move in a row works one time in three: over a few tries it looks better than it is.
    const again = (option: string) => option.split(', ').some((part, i) => {
      const n = Number(part.match(/^move (\d)/)?.[1])
      return n > 0 && !!side.active[i]?.volatiles.stall && !!dex.moves.get(req.active![i]!.moves[n - 1]!.id).stallingMove
    })
    guided = [...guided.filter(option => !again(option)), ...statusChoices(battle, side, req.active, usual)]
  }
  if (guide === 'switch' || guide === 'habits') guided.push(...switchChoices(battle, side, req.active, usual))
  if (mode === 'few') {
    return best([choose(battle, side, { attacksOnly: true }), choose(battle, side, { protect: 0 }), choose(battle, side, { protect: 1 }), ...guided])
  }
  const parts = usual.split(', ')
  const together = [...parts]
  req.active.forEach((active, i) => {
    if (parts[i] === 'pass') return
    const suffix = parts[i]!.endsWith(' mega') ? ' mega' : ''
    const joint = (option: string) => parts.map((part, k) => (k === i ? option : part)).join(', ')
    // Two Pokémon cannot switch to the same teammate.
    const options = slotOptions(battle, side, i, active, suffix).filter(o => !o.startsWith('switch') || !parts.includes(o))
    together[i] = best(options.map(joint)).split(', ')[i]!
  })
  // Each slot was judged next to the other's usual choice: check that the two picks also work together.
  if (together[0]?.startsWith('switch') && together[0] === together[1]) together[1] = parts[1]!
  return best([...scores.keys(), together.join(', '), ...guided])
}

/**
 * What each thing a slot could do is worth next to the other slot's part of `usual`, as the planner rates it:
 * the standing in HP bars after `depth` turns, averaged over `tries`. Empty when there is nothing to choose.
 */
export function rateOptions(battle: Battle, side: Side, usual: string): { option: string, score: number }[][] {
  const req = side.activeRequest as { active?: ActiveRequest[] }
  if (!req.active) return []
  const state = battle.toJSON()
  const parts = usual.split(', ')
  return req.active.map((active, i) => {
    if (!parts[i] || parts[i] === 'pass') return []
    const suffix = parts[i]!.endsWith(' mega') ? ' mega' : ''
    const options = slotOptions(battle, side, i, active, suffix).filter(o => !o.startsWith('switch') || !parts.includes(o))
    return [...new Set([parts[i]!, ...options])].map(option => ({
      option,
      score: tryOut(battle, side, state, parts.map((part, k) => (k === i ? option : part)).join(', ')) / settings.tries,
    }))
  })
}

/**
 * What `choice` leaves on the table, in HP bars: how much more the best thing each slot could do was worth,
 * rated one turn ahead and summed. One turn is what the planner judges best, and it is the turn a viewer of the
 * replay sees. It is hindsight, as the viewer's is: the foe's answer is the one it draws, so a good choice that
 * the answer made useless counts too. It ranks games; it does not tell a blunder from bad luck.
 * The battle itself is left as it was, so a judged game is the same game.
 */
export function judged(battle: Battle, side: Side, choice: string): number {
  const { depth, tries } = settings
  // shortcut: one try an option, so that every game of a run can be judged: over a game its waste ranks 60 games
  // like nine tries do at 0.70 (three: 0.89, at 2.6 times the time), judge the best again if that is too loose.
  Object.assign(settings, { depth: { p1: 1, p2: 1 }, tries: 1 })
  try {
    return rateOptions(battle, side, choice).reduce((sum, options) => sum + Math.max(0, ...options.map(o => o.score - options[0]!.score)), 0)
  }
  finally {
    Object.assign(settings, { depth, tries })
  }
}

/** Choices the simulator refused since the module loaded. Tests keep this empty. */
export const refused: string[] = []

/**
 * Plays one game. Returns 1 when `a` wins, 0 when `b` wins, 0.5 for a tie or a game that never ends.
 * `onTurn` sees the battle at the start of every turn, `onChoice` each side's choice before it is played.
 */
export function playGame(a: Member[], b: Member[], seed: number, debug?: (log: string[]) => void, onTurn?: (battle: Battle) => void, onChoice?: (battle: Battle, side: Side, choice: string) => void): number {
  const battle = new Battle({ formatid: FORMAT, seed: [seed, seed >>> 8, seed >>> 16, 1].map(x => x & 0xffff).join(',') as PRNGSeed })
  battle.setPlayer('p1', { name: 'a', team: a.map(toSet) })
  battle.setPlayer('p2', { name: 'b', team: b.map(toSet) })
  let turn = 0
  for (let step = 0; !battle.ended && step < 400; step++) {
    advance(
      battle,
      (side) => {
        const mode = settings.plan[side.id as 'p1' | 'p2']
        const choice = mode === 'none' ? choose(battle, side) : plan(battle, side, mode)
        onChoice?.(battle, side, choice)
        return choice
      },
      (side, choice) => refused.push(`${side.choice.error} << ${choice}`),
    )
    if (battle.turn > turn && !battle.ended) {
      turn = battle.turn
      onTurn?.(battle)
    }
  }
  if (debug) debug(battle.log)
  return battle.winner === 'a' ? 1 : battle.winner === 'b' ? 0 : 0.5
}

/** A team can be simulated once every member has a move. */
export const playable = (team: Member[]) => team.length > 0 && team.every(m => m.moves.length > 0)

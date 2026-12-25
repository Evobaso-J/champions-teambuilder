// What a position is made of, and how to read it from a replay log. `standing()` in sim.ts weighs
// these counts; scripts/train.ts learns the weights from real games.
import { toID } from '@smogon/calc'
import { battleForme, gen, isMegaStone } from './dex'
import type { Member } from './dex'
import { readSheet } from './sheets'
import weights from './weights.json'

export type Weights = typeof weights
export type Feature = keyof Weights
/** One side's counts, one per weight. */
export type Features = Record<Feature, number>

export const FEATURES = Object.keys(weights) as Feature[]
const COSTS = new Set<Feature>([
  'brn', 'brnPhysical', 'par', 'slp', 'frz', 'psn', 'tox', 'weatherDamp', 'taunt', 'encore', 'confusion', 'leechSeed', 'stalled',
])
export const noFeatures = () => Object.fromEntries(FEATURES.map(k => [k, 0])) as Features
/** The counts in `FEATURES` order, status conditions negated: their weights are costs, stored positive. */
export const vector = (f: Features) => FEATURES.map(k => (COSTS.has(k) ? -f[k] : f[k]))

/** The count a status condition goes in: a burn costs a physical attacker more. */
export const statusFeature = (status: string, base?: { atk: number, spa: number }) =>
  (status === 'brn' && base && base.atk > base.spa ? 'brnPhysical' : status) as Feature

/** One pair's share of `first`: 1 when the first action speed is the higher one, half on a tie. */
export const outspeeds = (mine: number, theirs: number) => (mine > theirs ? 1 : mine === theirs ? 0.5 : 0)

/** How one active Pokémon's own types hit another: 1 when its better type is super effective, -1 when both are resisted, else 0. */
export function edge(mine: readonly string[], theirs: readonly string[]) {
  if (!mine.length) return 0
  const best = Math.max(...mine.map(type => theirs.reduce((x, t) => x * (gen.types.get(toID(type))?.effectiveness[t as 'Normal'] ?? 1), 1)))
  return best > 1 ? 1 : best < 1 ? -1 : 0
}

/** By the simulator's weather id: the ability that doubles Speed in it, the move type it strengthens and the one it weakens. */
const WEATHERS: Record<string, { speed: string, up?: string, down?: string }> = {
  sunnyday: { speed: 'chlorophyll', up: 'Fire', down: 'Water' },
  raindance: { speed: 'swiftswim', up: 'Water', down: 'Fire' },
  sandstorm: { speed: 'sandrush' },
  snowscape: { speed: 'slushrush' },
}
const TERRAINS: Record<string, string> = { electricterrain: 'Electric', grassyterrain: 'Grass', psychicterrain: 'Psychic' }
/** The volatile statuses that are counted, by the simulator's id. */
const VOLATILES = { taunt: 'taunt', encore: 'encore', confusion: 'confusion', leechseed: 'leechSeed', substitute: 'substitute' } as const
/** The `-singleturn` lines of the moves that leave the simulator's `stall` volatile. */
const STALLS = new Set(['Protect', 'Endure', 'Wide Guard', 'Quick Guard'])

export const doublesSpeed = (ability: string, weather: string) => WEATHERS[weather]?.speed === toID(ability)

/** A Pokémon on the field, as both the log and the simulator can describe it. */
export interface Fighter {
  types: readonly string[]
  ability: string
  moves: readonly string[]
  /** Keyed by the simulator's ids. */
  volatiles: object
  /** It has not moved since it came in. */
  fresh: boolean
  /** It used a stalling move on the previous turn. */
  stalled: boolean
}

/** Adds what the field and its own state mean for one active Pokémon. */
export function countActive(f: Features, { types, ability, moves, volatiles, fresh, stalled }: Fighter, weather: string, terrain: string) {
  const hits = (type: string | undefined) => !!type && moves.some((name) => {
    const move = gen.moves.get(toID(name))
    return move?.type === type && move.category !== 'Status'
  })
  f.weatherSpeed += Number(doublesSpeed(ability, weather))
  f.weatherPower += Number(hits(WEATHERS[weather]?.up))
  f.weatherDamp += Number(hits(WEATHERS[weather]?.down))
  // Items that lift a Pokémon off the ground (Air Balloon) are ignored.
  f.terrainPower += Number(!types.includes('Flying') && toID(ability) !== 'levitate' && hits(TERRAINS[terrain]))
  for (const [id, feature] of Object.entries(VOLATILES)) f[feature] += Number(id in volatiles)
  f.fakeOut += Number(fresh && moves.some(m => toID(m) === 'fakeout'))
  f.stalled += Number(stalled)
}

export type Seat = 'p1' | 'p2'
export interface Mon {
  species: string
  hp: number
  status: string
  fainted: boolean
  boosts: Record<string, number>
  /** Its entry on the team sheet; undefined without one. */
  member?: Member
  item: string
  /** It has moved, or tried to, since it came in. */
  moved: boolean
  volatiles: Record<string, true>
  /** The last turn a stalling move of its own worked. */
  stalledOn?: number
}
export interface Side {
  mons: Map<string, Mon>
  slots: Record<string, string>
  conditions: Set<string>
  team?: Member[]
  megaUsed: boolean
  /** The turn its Tailwind started. */
  tailwindSince: number
}

const BROUGHT = 4

/** The mean base Speed of the revealed Pokémon still standing. Approximates the simulator's stored Speed. */
function speed(side: Side) {
  const known = [...side.mons.values()].filter(m => !m.fainted)
    .flatMap(m => gen.species.get(toID(m.species))?.baseStats.spe ?? [])
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined
}

const baseStats = (m: Mon) => gen.species.get(toID(m.species))?.baseStats
const types = (m: Mon) => gen.species.get(toID(m.species))?.types ?? []

// The sheet's forme, its Mega, else any forme of the species.
const memberOf = (team: Member[], species: string) =>
  team.find(m => m.species === species || battleForme(m.species, m.item) === species)
  ?? team.find(m => m.species.split('-')[0] === species.split('-')[0])

// shortcut: abilities changed in battle (Trace, Skill Swap) are not followed, read the `-ability` lines if they become common.
/** A Mega has its own ability; '' without a sheet. */
const abilityOf = (m: Mon) => {
  if (!m.member) return ''
  return m.species.includes('-Mega') ? gen.species.get(toID(m.species))?.abilities?.[0] ?? '' : m.member.ability
}

const active = (side: Side) => Object.values(side.slots).flatMap((nick) => {
  const m = side.mons.get(nick)
  return m && !m.fainted ? [m] : []
})

// shortcut: a name the calculator does not know (Aegislash, a cosmetic forme) never counts in `first`,
// map it to its base forme if one becomes common.
/** Negated under Trick Room, like the simulator's. */
export function actionSpeed(speed: number, stage: number, tailwind: boolean, paralysed: boolean, trickRoom: boolean) {
  const staged = speed * (stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage)) * (tailwind ? 2 : 1) * (paralysed ? 0.5 : 1)
  return trickRoom ? -staged : staged
}

function count(side: Side, foe: Side, { trickRoom, trickRoomSince, weather, terrain }: State, turn: number): Features {
  const f = noFeatures()
  const mons = [...side.mons.values()]
  const standing = mons.filter(m => !m.fainted)
  // A Pokémon not revealed yet is alive, at full HP and healthy.
  const hidden = Math.max(0, BROUGHT - side.mons.size)
  f.alive = BROUGHT - (mons.length - standing.length)
  f.hp = standing.reduce((sum, m) => sum + m.hp, hidden)
  for (const m of standing) {
    if (m.status) f[statusFeature(m.status, baseStats(m))]++
  }
  // Base Speed approximates the simulator's stat.
  const order = (s: Side, m: Mon) => actionSpeed((baseStats(m)?.spe ?? NaN) * (doublesSpeed(abilityOf(m), weather) ? 2 : 1),
    m.boosts.spe ?? 0, s.conditions.has('tailwind'), m.status === 'par', trickRoom)
  f.alone = Number(f.alive === 1)
  f.bestHp = Math.max(hidden ? 1 : 0, ...standing.map(m => m.hp))
  for (const m of active(side)) {
    f.onField++
    f.activeHp += m.hp
    for (const t of active(foe)) {
      f.first += outspeeds(order(side, m), order(foe, t))
      const hit = edge(types(m), types(t))
      f.matchup += Number(hit > 0)
      f.resisted += Number(hit < 0)
    }
    const b = m.boosts
    f.offence += Math.max(b.atk ?? 0, b.spa ?? 0)
    f.speed += b.spe ?? 0
    f.bulk += (b.def ?? 0) + (b.spd ?? 0)
    countActive(f, {
      types: types(m),
      ability: abilityOf(m),
      moves: m.member?.moves ?? [],
      volatiles: m.volatiles,
      fresh: !m.moved,
      stalled: m.stalledOn === turn - 1,
    }, weather, terrain)
  }
  if (side.team) {
    // A Pokémon not revealed yet holds its item.
    f.items = hidden + standing.filter(m => m.item).length
    const revealed = new Set(mons.map(m => m.member))
    f.megaLeft = Number(!side.megaUsed && (standing.some(m => isMegaStone(m.item))
      || (hidden > 0 && side.team.some(m => !revealed.has(m) && isMegaStone(m.item)))))
  }
  f.tailwind = Number(side.conditions.has('tailwind'))
  f.screen = ['reflect', 'lightscreen', 'auroraveil'].filter(s => side.conditions.has(s)).length
  const [mine, theirs] = [speed(side), speed(foe)]
  f.trickRoom = Number(trickRoom && mine !== undefined && theirs !== undefined && mine < theirs)
  // Tailwind lasts 4 turns and Trick Room 5, the one they start on included.
  if (f.tailwind) f.tailwindTurns = 4 - (turn - side.tailwindSince)
  if (f.trickRoom) f.trickRoomTurns = 5 - (turn - trickRoomSince)
  return f
}

/** The state of a game as its log has told it so far. */
export interface State {
  sides: Record<Seat, Side>
  trickRoom: boolean
  /** The turn Trick Room started. */
  trickRoomSince: number
  /** The simulator's ids, '' for none. */
  weather: string
  terrain: string
  turn: number
}

/**
 * Reads a replay log line by line: `visit` gets each line, split on "|", before it changes the state. Returns who won.
 * `sheets` are the two teams, for a log without `|showteam|` lines.
 */
export function walk(log: string[], visit: (parts: string[], state: State) => void, sheets?: Record<Seat, Member[]>): Seat | undefined {
  const blank = (): Side => ({ mons: new Map(), slots: {}, conditions: new Set(), megaUsed: false, tailwindSince: 0 })
  const sides: Record<Seat, Side> = { p1: blank(), p2: blank() }
  const names: Record<string, Seat> = {}
  if (sheets) {
    sides.p1.team = sheets.p1
    sides.p2.team = sheets.p2
  }
  let trickRoom = false
  let trickRoomSince = 0
  let weather = ''
  let terrain = ''
  let turn = 0
  let winner: Seat | undefined
  const condition = (mon: Mon, text: string) => {
    const [hp = '', status = ''] = text.split(' ')
    const [now, max] = hp.split('/')
    mon.fainted = status === 'fnt'
    mon.hp = mon.fainted ? 0 : parseInt(now!) / parseInt(max!)
    mon.status = mon.fainted ? '' : status
  }

  for (let i = 0; i < log.length; i++) {
    const parts = log[i]!.split('|')
    const [, cmd, a = '', b = '', c = ''] = parts
    // The simulator's own logs write some lines twice after "|split|": a private view, then the public one.
    if (cmd === 'split') {
      i++
      continue
    }
    visit(parts, { sides, trickRoom, trickRoomSince, weather, terrain, turn })
    if (cmd === 'player' && b) names[b] = a as Seat
    else if (cmd === 'turn') turn = Number(a)
    else if (cmd === 'showteam' && sides[a as Seat]) sides[a as Seat].team ??= readSheet(parts.slice(3).join('|')).team
    else if (cmd === '-weather') weather = a === 'none' ? '' : toID(a)
    else if (cmd === 'win') winner = names[a]
    else if (cmd === '-fieldstart' && a === 'move: Trick Room') [trickRoom, trickRoomSince] = [true, turn]
    else if (cmd === '-fieldend' && a === 'move: Trick Room') trickRoom = false
    // A new terrain replaces the old one without a `-fieldend`.
    else if (cmd === '-fieldstart' && a.endsWith(' Terrain')) terrain = toID(a.replace(/^move: /, ''))
    else if (cmd === '-fieldend' && toID(a.replace(/^move: /, '')) === terrain) terrain = ''
    // shortcut: swapped, copied and inverted stages (and Baton Pass, Court Change) are ignored,
    // read those lines if the learned stage weights start to matter.
    else if (cmd === '-clearallboost') {
      for (const side of Object.values(sides)) {
        for (const m of side.mons.values()) m.boosts = {}
      }
    }

    // The rest is about one side ("p1: Name") or one Pokémon ("p1a: Nick", "p1: Nick" on the bench).
    const side = sides[a.slice(0, 2) as Seat]
    if (!side) continue
    if (cmd === '-sidestart') {
      side.conditions.add(toID(b.replace(/^move: /, '')))
      if (b === 'move: Tailwind') side.tailwindSince = turn
    }
    else if (cmd === '-sideend') side.conditions.delete(toID(b.replace(/^move: /, '')))
    const nick = a.slice(a.indexOf(': ') + 2)
    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      const slot = a[2]!
      const left = side.mons.get(side.slots[slot]!)
      const mon: Mon = side.mons.get(nick) ?? { species: '', hp: 1, status: '', fainted: false, boosts: {}, item: '', moved: false, volatiles: {} }
      mon.species = b.split(',')[0]!
      if (!side.mons.has(nick)) {
        mon.member = side.team && memberOf(side.team, mon.species)
        mon.item = mon.member?.item ?? ''
      }
      mon.boosts = {}
      // shortcut: when an Illusion breaks, the disguise is forgotten along with anything that happened
      // to it before, keep its earlier state if Zoroark becomes common.
      if (cmd === 'replace' && left && side.slots[slot] !== nick) {
        Object.assign(mon, { hp: left.hp, status: left.status, boosts: left.boosts, moved: left.moved, volatiles: left.volatiles, stalledOn: left.stalledOn })
        side.mons.delete(side.slots[slot]!)
      }
      else {
        // An Illusion breaking is not a new switch-in. Baton Pass and Shed Tail hand-overs are ignored.
        if (cmd !== 'replace') Object.assign(mon, { moved: false, volatiles: {}, stalledOn: undefined })
        if (left) Object.assign(left, { boosts: {}, volatiles: {} })
      }
      if (c) condition(mon, c)
      side.mons.set(nick, mon)
      side.slots[slot] = nick
      continue
    }
    // A move an ability stops names that ability's holder, and the Pokémon that tried it after "[of]".
    if (cmd === 'cant') {
      const of = parts.find(x => x.startsWith('[of] '))?.slice('[of] '.length) ?? a
      const tried = sides[of.slice(0, 2) as Seat]?.mons.get(of.slice(of.indexOf(': ') + 2))
      if (tried) tried.moved = true
      continue
    }
    const mon = side.mons.get(nick)
    if (!mon) continue
    const effect = b.replace(/^move: /, '')
    if ((cmd === 'move' && !parts.some(x => x.startsWith('[from]'))) || (cmd === '-damage' && parts.includes('[from] confusion'))) mon.moved = true
    if (cmd === '-start' && toID(effect) in VOLATILES) mon.volatiles[toID(effect)] = true
    else if (cmd === '-end') Reflect.deleteProperty(mon.volatiles, toID(effect))
    else if (cmd === '-singleturn' && STALLS.has(effect)) mon.stalledOn = turn
    else if (cmd === '-mega') side.megaUsed = true
    else if (cmd === '-item') mon.item = b
    else if (cmd === '-enditem') mon.item = ''
    else if (cmd === 'detailschange') mon.species = b.split(',')[0]!
    else if (cmd === '-damage' || cmd === '-heal' || cmd === '-sethp') condition(mon, b)
    else if (cmd === '-status') mon.status = b
    else if (cmd === '-curestatus') mon.status = ''
    else if (cmd === 'faint') Object.assign(mon, { hp: 0, status: '', fainted: true, boosts: {}, volatiles: {} })
    else if (cmd === '-boost') mon.boosts[b] = (mon.boosts[b] ?? 0) + Number(c)
    else if (cmd === '-unboost') mon.boosts[b] = (mon.boosts[b] ?? 0) - Number(c)
    else if (cmd === '-setboost') mon.boosts[b] = Number(c)
    else if (cmd === '-clearboost') mon.boosts = {}
    else if (cmd === '-clearnegativeboost') mon.boosts = Object.fromEntries(Object.entries(mon.boosts).filter(([, n]) => n > 0))
  }
  return winner
}

/** Both sides' counts at the start of every turn of a replay, and who won. Undefined without a winner. */
export function readPositions(log: string[], sheets?: Record<Seat, Member[]>): { winner: Seat, turns: Record<Seat, Features>[] } | undefined {
  const turns: Record<Seat, Features>[] = []
  const winner = walk(log, ([, cmd, a], state) => {
    const { p1, p2 } = state.sides
    if (cmd === 'turn') turns.push({ p1: count(p1, p2, state, Number(a)), p2: count(p2, p1, state, Number(a)) })
  }, sheets)
  return winner && { winner, turns }
}

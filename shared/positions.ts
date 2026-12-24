// What a position is made of, and how to read it from a replay log. `standing()` in sim.ts weighs
// these counts; scripts/train.ts learns the weights from real games.
import { toID } from '@smogon/calc'
import { gen } from './dex'
import weights from './weights.json'

export type Weights = typeof weights
export type Feature = keyof Weights
/** One side's counts, one per weight. */
export type Features = Record<Feature, number>

export const FEATURES = Object.keys(weights) as Feature[]
const COSTS = new Set<Feature>(['brn', 'brnPhysical', 'par', 'slp', 'frz', 'psn', 'tox'])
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

export type Seat = 'p1' | 'p2'
export interface Mon { species: string, hp: number, status: string, fainted: boolean, boosts: Record<string, number> }
export interface Side { mons: Map<string, Mon>, slots: Record<string, string>, conditions: Set<string> }

const BROUGHT = 4

/** The mean base Speed of the revealed Pokémon still standing. Approximates the simulator's stored Speed. */
function speed(side: Side) {
  const known = [...side.mons.values()].filter(m => !m.fainted)
    .flatMap(m => gen.species.get(toID(m.species))?.baseStats.spe ?? [])
  return known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined
}

const baseStats = (m: Mon) => gen.species.get(toID(m.species))?.baseStats
const types = (m: Mon) => gen.species.get(toID(m.species))?.types ?? []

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

function count(side: Side, foe: Side, trickRoom: boolean): Features {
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
  const order = (s: Side, m: Mon) => actionSpeed(baseStats(m)?.spe ?? NaN, m.boosts.spe ?? 0, s.conditions.has('tailwind'), m.status === 'par', trickRoom)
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
  }
  f.tailwind = Number(side.conditions.has('tailwind'))
  f.screen = ['reflect', 'lightscreen', 'auroraveil'].filter(s => side.conditions.has(s)).length
  const [mine, theirs] = [speed(side), speed(foe)]
  f.trickRoom = Number(trickRoom && mine !== undefined && theirs !== undefined && mine < theirs)
  return f
}

/** The state of a game as its log has told it so far. */
export interface State { sides: Record<Seat, Side>, trickRoom: boolean }

/** Reads a replay log line by line: `visit` gets each line, split on "|", before it changes the state. Returns who won. */
export function walk(log: string[], visit: (parts: string[], state: State) => void): Seat | undefined {
  const blank = (): Side => ({ mons: new Map(), slots: {}, conditions: new Set() })
  const sides: Record<Seat, Side> = { p1: blank(), p2: blank() }
  const names: Record<string, Seat> = {}
  let trickRoom = false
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
    visit(parts, { sides, trickRoom })
    if (cmd === 'player' && b) names[b] = a as Seat
    else if (cmd === 'win') winner = names[a]
    else if (cmd === '-fieldstart' && a === 'move: Trick Room') trickRoom = true
    else if (cmd === '-fieldend' && a === 'move: Trick Room') trickRoom = false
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
    if (cmd === '-sidestart') side.conditions.add(toID(b.replace(/^move: /, '')))
    else if (cmd === '-sideend') side.conditions.delete(toID(b.replace(/^move: /, '')))
    const nick = a.slice(a.indexOf(': ') + 2)
    if (cmd === 'switch' || cmd === 'drag' || cmd === 'replace') {
      const slot = a[2]!
      const left = side.mons.get(side.slots[slot]!)
      const mon = side.mons.get(nick) ?? { species: '', hp: 1, status: '', fainted: false, boosts: {} }
      mon.species = b.split(',')[0]!
      mon.boosts = {}
      // shortcut: when an Illusion breaks, the disguise is forgotten along with anything that happened
      // to it before, keep its earlier state if Zoroark becomes common.
      if (cmd === 'replace' && left && side.slots[slot] !== nick) {
        Object.assign(mon, { hp: left.hp, status: left.status, boosts: left.boosts })
        side.mons.delete(side.slots[slot]!)
      }
      else if (left) {
        left.boosts = {}
      }
      if (c) condition(mon, c)
      side.mons.set(nick, mon)
      side.slots[slot] = nick
      continue
    }
    const mon = side.mons.get(nick)
    if (!mon) continue
    if (cmd === 'detailschange') mon.species = b.split(',')[0]!
    else if (cmd === '-damage' || cmd === '-heal' || cmd === '-sethp') condition(mon, b)
    else if (cmd === '-status') mon.status = b
    else if (cmd === '-curestatus') mon.status = ''
    else if (cmd === 'faint') Object.assign(mon, { hp: 0, status: '', fainted: true, boosts: {} })
    else if (cmd === '-boost') mon.boosts[b] = (mon.boosts[b] ?? 0) + Number(c)
    else if (cmd === '-unboost') mon.boosts[b] = (mon.boosts[b] ?? 0) - Number(c)
    else if (cmd === '-setboost') mon.boosts[b] = Number(c)
    else if (cmd === '-clearboost') mon.boosts = {}
    else if (cmd === '-clearnegativeboost') mon.boosts = Object.fromEntries(Object.entries(mon.boosts).filter(([, n]) => n > 0))
  }
  return winner
}

/** Both sides' counts at the start of every turn of a replay, and who won. Undefined without a winner. */
export function readPositions(log: string[]): { winner: Seat, turns: Record<Seat, Features>[] } | undefined {
  const turns: Record<Seat, Features>[] = []
  const winner = walk(log, ([, cmd], { sides, trickRoom }) => {
    if (cmd === 'turn') turns.push({ p1: count(sides.p1, sides.p2, trickRoom), p2: count(sides.p2, sides.p1, trickRoom) })
  })
  return winner && { winner, turns }
}

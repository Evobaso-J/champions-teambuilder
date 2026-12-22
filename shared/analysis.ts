import { Field, Move, Pokemon, calculate, toID } from '@smogon/calc'
import type { StatsTable } from '@smogon/calc'
import { SP_MAX, TYPES, battleForme, emptySp, gen, typesOf } from './dex'
import type { Member, Threat } from './dex'

type Weather = 'Sun' | 'Rain' | 'Sand' | 'Snow'
type Terrain = 'Electric' | 'Grassy' | 'Psychic' | 'Misty'

const WEATHER: Record<string, Weather> = {
  'Drought': 'Sun', 'Drizzle': 'Rain', 'Sand Stream': 'Sand', 'Snow Warning': 'Snow',
}
const TERRAIN: Record<string, Terrain> = {
  'Electric Surge': 'Electric', 'Grassy Surge': 'Grassy', 'Psychic Surge': 'Psychic', 'Misty Surge': 'Misty',
}
const ABILITY_IMMUNITY: Record<string, string> = {
  'Levitate': 'Ground', 'Earth Eater': 'Ground', 'Flash Fire': 'Fire', 'Well-Baked Body': 'Fire',
  'Water Absorb': 'Water', 'Storm Drain': 'Water', 'Dry Skin': 'Water', 'Volt Absorb': 'Electric',
  'Lightning Rod': 'Electric', 'Motor Drive': 'Electric', 'Sap Sipper': 'Grass',
}

/** Forme and ability a member fights with: the Mega's when it holds its own stone. */
function inBattle(m: Pick<Member, 'species' | 'item' | 'ability'>) {
  const forme = battleForme(m.species, m.item)
  const ability = forme === m.species ? m.ability : gen.species.get(toID(forme))?.abilities?.[0] ?? m.ability
  return { forme, ability }
}

function toCalc(m: Member, sp: StatsTable = m.sp) {
  const { forme, ability } = inBattle(m)
  return new Pokemon(gen, forme, { item: m.item || undefined, ability: ability || undefined, nature: m.nature, evs: sp })
}

export function statsOf(m: Member): StatsTable {
  return toCalc(m).stats
}

// --- Types -----------------------------------------------------------------

export interface TypeRow { type: string, mults: number[], weak: number, resist: number }

/** How each attacking type hits each member, abilities included. */
export function typeChart(team: Member[]): TypeRow[] {
  return TYPES.map((type) => {
    const effectiveness = gen.types.get(toID(type))!.effectiveness as Record<string, number>
    const mults = team.map((m) => {
      const { forme, ability } = inBattle(m)
      if (ABILITY_IMMUNITY[ability] === type) return 0
      return typesOf(forme).reduce((x, t) => x * (effectiveness[t] ?? 1), 1)
    })
    return { type, mults, weak: mults.filter(x => x > 1).length, resist: mults.filter(x => x < 1).length }
  })
}

// --- Roles -----------------------------------------------------------------

const ROLE_MOVES: Record<string, string[]> = {
  fakeOut: ['Fake Out'],
  speedControl: ['Tailwind', 'Trick Room', 'Icy Wind', 'Electroweb', 'Thunder Wave', 'Scary Face', 'Bulldoze', 'Rock Tomb'],
  redirection: ['Follow Me', 'Rage Powder'],
  protect: ['Protect', 'Detect', 'Spiky Shield', 'King\'s Shield', 'Baneful Bunker', 'Silk Trap', 'Burning Bulwark'],
  support: ['Helping Hand', 'Wide Guard', 'Quick Guard', 'Coaching', 'Parting Shot', 'Taunt', 'Encore', 'Haze'],
}
const ROLE_ABILITIES: Record<string, string[]> = {
  intimidate: ['Intimidate'],
  field: [...Object.keys(WEATHER), ...Object.keys(TERRAIN)],
}

export interface Role { id: string, members: string[] }

export function roles(team: Member[]): Role[] {
  const who = (test: (m: Member) => boolean) => team.filter(test).map(m => m.species)
  const move = (m: Member, test: (mv: NonNullable<ReturnType<typeof gen.moves.get>>) => boolean) =>
    m.moves.some((name) => {
      const mv = gen.moves.get(toID(name))
      return !!mv && test(mv)
    })
  return [
    ...Object.entries(ROLE_MOVES).map(([id, list]) => ({ id, members: who(m => m.moves.some(x => list.includes(x))) })),
    { id: 'priority', members: who(m => move(m, mv => (mv.priority ?? 0) > 0 && mv.category !== 'Status' && mv.name !== 'Fake Out')) },
    { id: 'spread', members: who(m => move(m, mv => mv.category !== 'Status' && (mv.target === 'allAdjacentFoes' || mv.target === 'allAdjacent'))) },
    ...Object.entries(ROLE_ABILITIES).map(([id, list]) => ({ id, members: who(m => list.includes(inBattle(m).ability)) })),
  ]
}

// --- Threats ---------------------------------------------------------------

function maxed(...stats: (keyof StatsTable)[]): StatsTable {
  const sp = emptySp()
  for (const s of stats) sp[s] = SP_MAX
  return sp
}

/** A meta Pokémon with its most used item, ability and nature. Spreads are never public, so the caller picks one. */
function threatMember(t: Threat, sp: StatsTable): Member {
  return {
    species: t.name,
    item: t.items[0]?.name ?? '',
    ability: t.abilities[0]?.name ?? gen.species.get(toID(t.name))?.abilities?.[0] ?? '',
    nature: t.natures[0]?.name ?? 'Hardy',
    moves: t.moves.filter(m => m.pct >= 10).map(m => m.name),
    sp,
  }
}

export interface Hit { attacker: string, defender: string, move: string, min: number, max: number }

/** Best damaging move of `a` into `d`, as % of the defender's HP. */
function bestHit(a: Member, aSp: StatsTable, d: Member, dSp: StatsTable): Hit | null {
  const attacker = toCalc(a, aSp)
  const defender = toCalc(d, dSp)
  const field = new Field({ gameType: 'Doubles', weather: WEATHER[inBattle(a).ability], terrain: TERRAIN[inBattle(a).ability] })
  let best: Hit | null = null
  for (const name of a.moves) {
    const data = gen.moves.get(toID(name))
    if (!data || data.category === 'Status') continue
    const [lo, hi] = calculate(gen, attacker, defender, new Move(gen, name), field).range()
    const hp = defender.maxHP()
    const hit = { attacker: a.species, defender: d.species, move: name, min: Math.round(100 * lo / hp), max: Math.round(100 * hi / hp) }
    if (!best || hit.max > best.max) best = hit
  }
  return best
}

export interface Matchup {
  threat: Threat
  /** Our strongest hit into the threat at full bulk: the least we can count on. */
  answer: Hit | null
  /** The threat's strongest hit into us at full offence: the most we must survive. */
  danger: Hit | null
  /** Members the threat knocks out in one blow even on its lowest damage roll. */
  kos: string[]
}

export function matchups(team: Member[], threats: Threat[]): Matchup[] {
  const pick = (hits: (Hit | null)[]) => hits.reduce<Hit | null>((a, b) => (b && (!a || b.max > a.max) ? b : a), null)
  return threats.map((threat) => {
    const bulky = threatMember(threat, maxed('hp', 'def', 'spd'))
    const strong = threatMember(threat, maxed('atk', 'spa'))
    const incoming = team.map(m => bestHit(strong, strong.sp, m, m.sp))
    return {
      threat,
      answer: pick(team.map(m => bestHit(m, m.sp, bulky, bulky.sp))),
      danger: pick(incoming),
      kos: incoming.filter(h => h && h.min >= 100).map(h => h!.defender),
    }
  })
}

// --- Speed -----------------------------------------------------------------

export interface SpeedRow { name: string, mine: boolean, speed: number, min?: number }

/** Team speeds next to each threat's range, from no speed points to 32. */
export function speeds(team: Member[], threats: Threat[]): SpeedRow[] {
  return [
    ...team.map(m => ({ name: m.species, mine: true, speed: statsOf(m).spe })),
    ...threats.map(t => ({
      name: t.name,
      mine: false,
      speed: statsOf(threatMember(t, maxed('spe'))).spe,
      min: statsOf(threatMember(t, emptySp())).spe,
    })),
  ].sort((a, b) => b.speed - a.speed)
}

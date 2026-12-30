import { Field, Move, Pokemon, calculate, toID } from '@smogon/calc'
import type { StatsTable } from '@smogon/calc'
import { TYPES, battleForme, gen, megaStones, typesOf } from './dex'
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

function toCalc(m: Member) {
  const { forme, ability } = inBattle(m)
  return new Pokemon(gen, forme, { item: m.item || undefined, ability: ability || undefined, nature: m.nature, evs: m.sp })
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

/** A meta Pokémon as it is most often built: top item and ability, the ladder's top nature and stat points. */
function threatMember(t: Threat): Member {
  return {
    species: t.name,
    item: t.items[0]?.name ?? '',
    ability: t.abilities[0]?.name ?? gen.species.get(toID(t.name))?.abilities?.[0] ?? '',
    nature: t.nature,
    moves: t.moves.filter(m => m.pct >= 10).map(m => m.name),
    sp: t.spread,
  }
}

export interface Hit { attacker: string, defender: string, move: string, min: number, max: number }

/** Best damaging move of `a` into `d`, as % of the defender's HP. */
function bestHit(a: Member, d: Member): Hit | null {
  const attacker = toCalc(a)
  const defender = toCalc(d)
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
  /** Our strongest hit into the threat's most common build. */
  answer: Hit | null
  /** The strongest hit that build has into us. */
  danger: Hit | null
  /** Members the threat knocks out in one blow even on its lowest damage roll. */
  kos: string[]
  /** Each member's best hit into the threat, and the threat's best hit into each member, in team order. */
  outgoing: (Hit | null)[]
  incoming: (Hit | null)[]
}

export function matchups(team: Member[], threats: Threat[]): Matchup[] {
  const pick = (hits: (Hit | null)[]) => hits.reduce<Hit | null>((a, b) => (b && (!a || b.max > a.max) ? b : a), null)
  return threats.map((threat) => {
    const foe = threatMember(threat)
    const incoming = team.map(m => bestHit(foe, m))
    const outgoing = team.map(m => bestHit(m, foe))
    return {
      threat,
      answer: pick(outgoing),
      danger: pick(incoming),
      kos: incoming.filter(h => h && h.min >= 100).map(h => h!.defender),
      outgoing,
      incoming,
    }
  })
}

// --- Speed -----------------------------------------------------------------

export interface SpeedRow { name: string, mine: boolean, speed: number }
/** A forme the Pokémon can fight in. `pct` is the share of sets with that Mega's stone. */
export interface SpeedForm { forme: string, speed: number, pct?: number }
/** A row with the set behind its speed. `share` is how many sets use the threat's spread, in %. */
export interface SpeedLine extends SpeedRow { forme: string, forms: SpeedForm[], nature: string, points: number, share?: number }

const megaForm = (m: Member, { item, forme, pct }: { item: string, forme: string, pct?: number }): SpeedForm =>
  ({ forme, speed: statsOf({ ...m, item }).spe, ...(pct && { pct }) })

function speedLine(m: Member, threat?: Threat): SpeedLine {
  const forme = battleForme(m.species, m.item)
  const stones = megaStones(m.species).map(stone => ({ ...stone, pct: threat?.items.find(i => i.name === stone.item)?.pct }))
  // One that Mega Evolves has every Mega of its species: the data lists a threat's top items only, and a held stone can be swapped.
  const evolves = threat ? stones.some(s => s.pct) : forme !== m.species
  const megas = evolves ? stones.map(s => megaForm(m, s)) : []
  const forms: SpeedForm[] = [{ forme: m.species, speed: statsOf({ ...m, item: '' }).spe }, ...megas]
  return {
    name: m.species,
    mine: !threat,
    forme,
    forms,
    speed: forms.find(f => f.forme === forme)!.speed,
    nature: m.nature,
    points: m.sp.spe,
    ...(threat && { share: threat.spreadShare }),
  }
}

/** Team speeds next to each threat's speed with its most common build. */
export function speeds(team: Member[], threats: Threat[]): SpeedLine[] {
  return [...team.map(m => speedLine(m)), ...threats.map(t => speedLine(threatMember(t), t))]
    .sort((a, b) => b.speed - a.speed)
}

/** The speed of a Pokémon picked to compare with the team, on the threats' side: any Mega it has is one to try. */
export function pickedSpeed(m: Member): SpeedLine {
  const line = speedLine(m)
  return { ...line, mine: false, forms: [line.forms[0]!, ...megaStones(m.species).map(s => megaForm(m, s))] }
}

/** Speed after stat stages and Tailwind, rounded down at each step as the game does. */
export function modifiedSpeed(speed: number, stage: number, tailwind: boolean): number {
  const staged = Math.floor(speed * (stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage)))
  return tailwind ? staged * 2 : staged
}

// Reads the team sheets of real replays into teams the simulator can play, and scores predictions.
import { toID } from '@smogon/calc'
import { SP_MAX, SP_TOTAL, STATS, battleForme, calcSpecies, emptySp, gen, meta } from './dex'
import type { Member } from './dex'

export type Spread = Pick<Member, 'nature' | 'sp'>

/**
 * Nature and stat points on a Pikalytics page for AI agents: the ladder's most common, else the top
 * build of the FAQ. `nature` is empty when the page gives none; null when it has neither line.
 */
export function parseSpread(markdown: string): Spread & { ladder: boolean } | null {
  // "**Top on ladder**: Adamant nature (71.6%), 2 HP / 32 Atk / 32 Spe SP spread (37.5%)"
  const ladder = /\*\*Top on ladder\*\*: (\w+) nature \([\d.]+%\), (.+?) SP spread/.exec(markdown)
  // "features a **** nature with an EV spread of `2/32/0/0/0/32`": stat points, in the order of STATS.
  const faq = /features a \*\*(\w*)\*\* nature with an EV spread of `(\d+(?:\/\d+){5})`/.exec(markdown)
  const found = ladder ?? faq
  if (!found) return null
  const values = ladder
    ? ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'].map(label => Number(new RegExp(`(\\d+) ${label}\\b`).exec(found[2]!)?.[1] ?? 0))
    : found[2]!.split('/').map(Number)
  const sp = emptySp()
  STATS.forEach((stat, i) => sp[stat] = values[i]!)
  const total = values.reduce((sum, v) => sum + v, 0)
  // Nothing, or more than the game allows, is not a spread to play.
  return total > 0 && total <= SP_TOTAL ? { nature: found[1]!, sp, ladder: !!ladder } : null
}

/**
 * The team of a `|showteam|` line. Sheets hide nature and stat points: those are Pikalytics', from
 * shared/meta.json or else from `spreads`. What Pikalytics does not say is chosen by role:
 * `roleNatures` counts the members given only a nature, `roleSpreads` those given both.
 */
export function readSheet(packed: string, spreads: Record<string, Spread> = {}): { team: Member[], roleNatures: number, roleSpreads: number } {
  let roleNatures = 0
  let roleSpreads = 0
  const team = packed.split(']').map((mon): Member => {
    const [nick = '', name = '', item = '', ability = '', moves = ''] = mon.split('|')
    // A name the calculator does not know (a cosmetic forme) is kept: the simulator may know it.
    const species: string = gen.species.get(toID(name || nick))?.name ?? (name || nick)
    const usual = meta.pokemon.find(p => p.name === species)
    const itemName: string = gen.items.get(toID(item))?.name ?? item
    const moveNames: string[] = moves.split(',').filter(Boolean).map(m => gen.moves.get(toID(m))?.name ?? m)
    let spread: Spread | undefined = usual ? { nature: usual.nature, sp: usual.spread } : spreads[species]
    if (!spread) {
      roleSpreads++
      spread = defaultSpread(battleForme(species, itemName), moveNames)
    }
    else if (!spread.nature) {
      roleNatures++
      spread = { nature: roleNature(battleForme(species, itemName), moveNames, spread.sp), sp: spread.sp }
    }
    return {
      species,
      item: itemName,
      ability: gen.abilities.get(toID(ability))?.name ?? ability,
      nature: spread.nature,
      moves: moveNames,
      sp: spread.sp,
    }
  })
  return { team, roleNatures, roleSpreads }
}

const baseStats = (species: string) => gen.species.get(toID(calcSpecies(species)))?.baseStats

/** The stat the damaging moves use; the higher base one when they do not say. */
function attackStat(species: string, moves: string[]): 'atk' | 'spa' {
  const base = baseStats(species)
  const count = (category: string) => moves.filter(m => gen.moves.get(toID(m))?.category === category).length
  const lean = count('Physical') - count('Special') || (base?.atk ?? 0) - (base?.spa ?? 0)
  return lean >= 0 ? 'atk' : 'spa'
}

/**
 * A nature for known stat points: raises the stat that got the most of them, lowers the attack the
 * Pokémon does not use.
 */
export function roleNature(species: string, moves: string[], sp: Member['sp']): string {
  const used = attackStat(species, moves)
  const unused = used === 'atk' ? 'spa' : 'atk'
  // The order settles ties: the sort is stable.
  const [raised] = (['spe', used, 'def', 'spd', unused] as const).toSorted((a, b) => sp[b] - sp[a])
  // A spread built on the attack the moves do not use keeps it, and gives up the other one.
  const lowered = raised === unused ? used : unused
  return [...gen.natures].find(n => n.plus === raised && n.minus === lowered)!.name
}

/**
 * A plausible nature and stat points for a Pokémon Pikalytics says nothing about: all into the stat
 * its damaging moves use, then into Speed when it is fast to begin with, HP otherwise.
 */
// shortcut: move category only (not Body Press or Foul Play) and one Speed cut-off; fit real spreads if validation asks for more.
export function defaultSpread(species: string, moves: string[]): Spread {
  const attack = attackStat(species, moves)
  const fast = (baseStats(species)?.spe ?? 0) >= 80
  const sp = { ...emptySp(), [attack]: SP_MAX, [fast ? 'spe' : 'hp']: SP_MAX }
  sp[fast ? 'hp' : 'def'] = SP_TOTAL - 2 * SP_MAX
  const nature = attack === 'atk' ? (fast ? 'Jolly' : 'Adamant') : (fast ? 'Timid' : 'Modest')
  return { nature, sp }
}

/** Area under the ROC curve: how often a game that was won got a higher prediction than one that was lost. */
export function auc(rows: { real: number, prediction: number }[]): number {
  const won = rows.filter(r => r.real === 1)
  const lost = rows.filter(r => r.real === 0)
  let sum = 0
  for (const w of won) {
    for (const l of lost) sum += w.prediction > l.prediction ? 1 : w.prediction === l.prediction ? 0.5 : 0
  }
  return sum / (won.length * lost.length)
}

export interface Row { id: string, real: number, prediction: number }

/** How well predictions match results. A prediction of exactly 0.5 counts as half right. */
export function score(rows: Omit<Row, 'id'>[]) {
  const mean = (f: (r: Omit<Row, 'id'>) => number) => rows.reduce((sum, r) => sum + f(r), 0) / rows.length
  return {
    auc: auc(rows),
    accuracy: mean(r => (r.prediction === 0.5 ? 0.5 : Number((r.prediction > 0.5) === (r.real === 1)))),
    brier: mean(r => (r.prediction - r.real) ** 2),
  }
}

/**
 * How much of a simulated edge over 50% shows in the results: the slope of results on predictions.
 * A rate from few games is partly luck, which flattens the slope: `clean` takes that luck out, as if
 * every matchup had been played without end, and `luck` is its share of the spread between predictions.
 */
export function edge(rows: Omit<Row, 'id'>[], games: number) {
  const mean = (f: (r: Omit<Row, 'id'>) => number) => rows.reduce((sum, r) => sum + f(r), 0) / rows.length
  const [prediction, real] = [mean(r => r.prediction), mean(r => r.real)]
  const together = mean(r => (r.prediction - prediction) * (r.real - real))
  const spread = mean(r => (r.prediction - prediction) ** 2)
  // The luck in a rate p measured over n games, estimated without bias from the rate itself.
  const luck = mean(r => r.prediction * (1 - r.prediction) / (games - 1))
  return { raw: together / spread, clean: together / (spread - luck), luck: luck / spread }
}

/**
 * 95% interval of each number `stat` returns, over 2000 resamples of `rows` with replacement.
 * Seeded, so the same rows always give the same interval.
 */
export function bootstrap<T>(rows: T[], stat: (sample: T[]) => number[]): [number, number][] {
  let seed = 1
  // mulberry32
  const random = () => {
    seed = (seed + 0x6D2B79F5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const samples = Array.from({ length: 2000 }, () => stat(rows.map(() => rows[Math.floor(random() * rows.length)]!)))
  return samples[0]!.map((_, i) => {
    // AUC is undefined on a resample where every game went the same way.
    const values = samples.map(s => s[i]!).filter(Number.isFinite).sort((a, b) => a - b)
    return [values[Math.floor(0.025 * values.length)]!, values[Math.ceil(0.975 * values.length) - 1]!]
  })
}

/** Two runs on the matchups they share: each one's scores, and b − a with its paired interval. */
export function compare(a: Row[], b: Row[]) {
  const other = new Map(b.map(r => [r.id, r]))
  const pairs = a.flatMap((r) => {
    const match = other.get(r.id)
    return match ? [{ a: r, b: match }] : []
  })
  const diff = (sample: typeof pairs) => {
    const x = score(sample.map(p => p.a))
    const y = score(sample.map(p => p.b))
    return [y.auc - x.auc, y.accuracy - x.accuracy, y.brier - x.brier]
  }
  const [aucCi, accuracyCi, brierCi] = bootstrap(pairs, diff)
  const [aucDiff, accuracyDiff, brierDiff] = diff(pairs)
  return {
    n: pairs.length,
    a: score(pairs.map(p => p.a)),
    b: score(pairs.map(p => p.b)),
    diff: {
      auc: { value: aucDiff!, ci: aucCi! },
      accuracy: { value: accuracyDiff!, ci: accuracyCi! },
      brier: { value: brierDiff!, ci: brierCi! },
    },
  }
}

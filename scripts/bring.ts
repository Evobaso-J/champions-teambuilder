// Learns how players arrange their six, which two lead and which two wait behind them: a conditional
// logit over the 90 arrangements, from the cached bo3 replays (pnpm replays). Reports it against the
// older two-step model (which four, then which two of them) and writes it to .replays/bring.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { toID } from '@smogon/calc'
import { arrangements, bringSeriesFeatures, consistent, features, matchup, pairFeatures, pairKey, readChoices } from '../shared/bring'
import type { Choice as Shown, LeadRates, Rates } from '../shared/bring'
import type { Seat } from '../shared/positions'
import { groupSeries, histories } from '../shared/series'
import type { History } from '../shared/series'
import type { Spread } from '../shared/sheets'
import { fit, heldOut, probabilities, standardErrors } from './fit'
import type { Choice } from './fit'
import { readReplays } from './replays.mjs'

type Row = ReturnType<typeof features>[number]
interface Side extends Shown { seat: Seat, foes: Shown['six'], history: History, rows: Row[], table: ReturnType<typeof matchup> }
interface Game { series: string, test: boolean, sides: Side[] }
/** As in scripts/policy.ts. */
const MIN_CHANCES = 15
const SLOTS = [0, 1, 2, 3, 4, 5]

// Written by `pnpm spreads`.
const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

const replays = readReplays('gen9championsvgc2026regmdbo3')
const { placed, unplaced } = groupSeries(replays)
// A game that could not be placed reads as a first game.
const past = histories([...placed, ...unplaced.map(replay => ({ series: replay.id, number: 1, replay }))])

const counts: Record<string, number> = {}
const count = (label: string) => (counts[label] = (counts[label] ?? 0) + 1)
let unreadable = 0
const games = replays.flatMap(({ id, players, log }): Game[] => {
  const choices = readChoices(log, spreads)
  if (!choices) {
    unreadable++
    return []
  }
  const sides = (['p1', 'p2'] as const).flatMap((seat) => {
    const own = choices[seat]
    const foes = choices[seat === 'p1' ? 'p2' : 'p1'].six
    const { six, shown, lead } = own
    if (six.length !== 6 || shown.includes(-1) || shown.length > 4) {
      count('left out: not six on the sheet, more than four shown or a Pokémon not on it')
      return []
    }
    if (lead.length < 2) {
      count('left out: no two leads (the game ended at team preview)')
      return []
    }
    count(`${shown.length} shown`)
    const table = matchup(six, foes)
    return [{ ...own, seat, foes, history: past.get(id)!, table, rows: features(six, foes, table) }]
  })
  return [{ series: players.map(toID).sort().join(' '), test: heldOut(players), sides }]
})

console.log(`games: ${games.length} with both sheets, ${unreadable} without`)
console.log(`sides (two per game): ${Object.entries(counts).sort().map(([label, n]) => `${label} ${n}`).join('; ')}`)
console.log(`sides with fewer than four shown train the arrangement model over every arrangement they could have been`)

/** How often each key was taken when it could be. Rare keys fall back to the rate across all, ''. */
function rates(sides: Side[], chances: (s: Side) => [string, boolean][]): Rates {
  const seen: Record<string, number> = {}
  const taken: Record<string, number> = {}
  for (const side of sides) {
    for (const [name, took] of chances(side)) {
      for (const key of [name, '']) {
        seen[key] = (seen[key] ?? 0) + 1
        taken[key] = (taken[key] ?? 0) + Number(took)
      }
    }
  }
  return Object.fromEntries(Object.entries(seen).filter(([, n]) => n >= MIN_CHANCES).map(([key, n]) => [key, taken[key]! / n]))
}

const training = games.filter(g => !g.test).flatMap(g => g.sides)
// A side that showed fewer than four says who led but not who waited.
const trainingFours = training.filter(s => s.shown.length === 4)
const species = (side: Side, i: number) => side.six[i]!.species
// shortcut: the rates include the choice they help predict in training, which flatters their weights
// there; leave the series out of its own rates if the held-out numbers ever depend on it.
const leadRates: LeadRates & { back: Rates } = {
  lead: rates(training, s => SLOTS.map(i => [species(s, i), s.lead.includes(i)])),
  back: rates(trainingFours, s => SLOTS.map(i => [species(s, i), s.shown.includes(i) && !s.lead.includes(i)])),
  pair: rates(training, s => arrangements.filter((_, o) => o % 6 === 0).map(({ lead }) => [
    pairKey(species(s, lead[0]!), species(s, lead[1]!)),
    lead.every(i => s.lead.includes(i)),
  ])),
}
const logRate = (from: Rates, name: string) => Math.log((from[name] ?? from['']!) + 0.01)

/** Takes the mean row away: it changes no probability and lets the descent take longer steps. */
function centred(x: number[][]) {
  const centre = x[0]!.map((_, f) => x.reduce((sum, row) => sum + row[f]!, 0) / x.length)
  return x.map(row => row.map((v, f) => v - centre[f]!))
}

let names: string[] = []
let seriesNames: string[] = []
let pairNames: string[] = []
const nonZero: number[] = []
let trainingOptions = 0
/** Every column of every arrangement of a side; each model takes its own. */
function sample(side: Side, test: boolean) {
  const { six, foes, table, rows, history, seat } = side
  const habit = (from: Rates, set: number[]) => set.reduce((sum, i) => sum + logRate(from, species(side, i)), 0)
  const summed = (role: string, set: number[]) => Object.fromEntries(Object.keys(rows[0]!).map(k =>
    [`${role} ${k}`, set.reduce((sum, i) => sum + rows[i]![k as keyof Row], 0)]))
  const x = arrangements.map((arrangement) => {
    const { lead, back } = arrangement
    const pair = pairFeatures(six, foes, lead, table, leadRates)
    const series = bringSeriesFeatures(history, seat, six, foes, arrangement, table)
    const row: Record<string, number> = {
      'lead habit': habit(leadRates.lead, lead),
      'back habit': habit(leadRates.back, back),
      ...summed('lead', lead),
      ...summed('back', back),
      ...pair,
      ...series,
    }
    pairNames = Object.keys(pair)
    seriesNames = Object.keys(series)
    names = Object.keys(row)
    const values = Object.values(row)
    if (!test) {
      trainingOptions++
      values.forEach((v, f) => (nonZero[f] = (nonZero[f] ?? 0) + Number(v !== 0)))
    }
    return values
  })
  const picked = arrangements.flatMap((a, o) => (consistent(a, side.lead, side.shown) ? [o] : []))
  return { x: centred(x), picked }
}

const clusters = new Map<string, Choice[]>()
for (const { series, sides } of games.filter(g => !g.test)) {
  clusters.set(series, [...clusters.get(series) ?? [], ...sides.map(s => sample(s, false))])
}
const train = [...clusters.values()].flat()
/** Held out, and judged, only where all four are known. */
const held = games.filter(g => g.test).flatMap(g => g.sides).filter(s => s.shown.length === 4)
const test = held.map(s => ({ ...sample(s, true), number: s.history.number }))
console.log(`arrangement model: ${train.length} training sides from ${clusters.size} series, ${test.length} held out (game 1: ${test.filter(t => t.number === 1).length}, games 2-3: ${test.filter(t => t.number > 1).length})`)

// The older two-step model, for comparison: a logit over the fours, then one over the pairs among them.
const combinations = (list: number[], k: number): number[][] =>
  k === 0 ? [[]] : list.flatMap((v, i) => combinations(list.slice(i + 1), k - 1).map(rest => [v, ...rest]))
const same = (a: number[], b: number[]) => a.length === b.length && a.every(v => b.includes(v))

function step(k: number, pool: (s: Side) => number[], picks: (s: Side) => number[]) {
  const habits = rates(trainingFours, s => pool(s).map(i => [species(s, i), picks(s).includes(i)]))
  const options = (side: Side, among: number[]) => {
    const rows = side.rows.map((row, i) => [logRate(habits, species(side, i)), ...Object.values(row)])
    const sets = combinations(among.toSorted((a, b) => a - b), k)
    return { sets, x: centred(sets.map(set => rows[0]!.map((_, f) => set.reduce((sum, i) => sum + rows[i]![f]!, 0)))) }
  }
  // A choice with a single option says nothing.
  const usable = training.filter(s => picks(s).length === k && pool(s).length > k)
  const { w } = fit(usable.map((side) => {
    const { sets, x } = options(side, pool(side))
    return { x, picked: sets.findIndex(set => same(set, picks(side))) }
  }))
  return (side: Side, among: number[]) => {
    const { sets, x } = options(side, among)
    const p = probabilities(w, x)
    return (set: number[]) => p[sets.findIndex(s => same(s, set))]!
  }
}

const bring = step(4, () => SLOTS, s => s.shown)
const lead = step(2, s => s.shown, s => s.lead)
const twoStep = held.map((side) => {
  const four = bring(side, SLOTS)
  const pairs = new Map(combinations(SLOTS, 4).map(set => [set.join(), lead(side, set)]))
  return arrangements.map(a => four([...a.lead, ...a.back]) * pairs.get([...a.lead, ...a.back].sort((x, y) => x - y).join())!(a.lead))
})

/** The likeliest set of positions, its odds summed over the arrangements that share it. Ties share the hit. */
function judge(p: number[], sets: number[][], truth: number[]) {
  const odds = new Map<string, { set: number[], p: number }>()
  sets.forEach((set, o) => {
    const key = set.toSorted((a, b) => a - b).join()
    odds.set(key, { set, p: (odds.get(key)?.p ?? 0) + p[o]! })
  })
  const top = Math.max(...[...odds.values()].map(v => v.p))
  const best = [...odds.values()].filter(v => v.p > top - 1e-12)
  return {
    right: best.reduce((sum, v) => sum + v.set.filter(i => truth.includes(i)).length, 0) / best.length,
    all: best.filter(v => same(v.set, truth)).length / best.length,
  }
}

const leads = arrangements.map(a => a.lead)
const fours = arrangements.map(a => [...a.lead, ...a.back])
const wholes = arrangements.map((_, o) => [o])
const percent = (x: number) => `${(100 * x).toFixed(1)}%`

const report: Record<string, object> = {}
function score(label: string, all: number[][], keep: (number: number) => boolean = () => true) {
  const part = test.flatMap(({ picked, number }, i) => (keep(number) ? [{ p: all[i]!, o: picked[0]! }] : []))
  const mean = (value: (s: typeof part[number]) => number) => part.reduce((sum, s) => sum + value(s), 0) / part.length
  const truth = (sets: number[][]) => mean(s => judge(s.p, sets, sets[s.o]!).right)
  const exact = (sets: number[][]) => percent(mean(s => judge(s.p, sets, sets[s.o]!).all))
  report[label] = {
    'leads /2': truth(leads).toFixed(3),
    'both leads': exact(leads),
    'brought /4': truth(fours).toFixed(3),
    'all four': exact(fours),
    'arrangement': percent(mean(s => judge(s.p, wholes, [s.o]).all)),
    'log loss': mean(s => -Math.log(s.p[s.o]!)).toFixed(4),
    // As the older lead model was judged: the four are known.
    'leads /2 given four': mean(s => judge(s.p.map((p, o) => (same(fours[o]!, fours[s.o]!) ? p : 0)), leads, leads[s.o]!).right).toFixed(3),
  }
}

/** Fits on these columns alone; returns the weights and the odds of each held-out side. */
function model(used: string[]) {
  const columns = used.map(k => names.indexOf(k))
  const only = <T extends Choice>(s: T): T => ({ ...s, x: s.x.map(row => columns.map(f => row[f]!)) })
  const { w, iterations } = fit(train.map(only))
  console.log(`fitted ${used.length} weights in ${iterations} iterations`)
  return { w, odds: test.map(t => probabilities(w, only(t).x)), errors: () => standardErrors(w, [...clusters.values()].map(c => c.map(only))) }
}

const HABITS = ['lead habit', 'back habit', 'pairHabit']
const noSlot = names.filter(n => !n.endsWith(' slot'))
const noSeries = noSlot.filter(n => !seriesNames.includes(n))
const ownOnly = noSeries.filter(n => !pairNames.includes(n))

const full = model(noSlot)
const still = model(noSeries)
const withSlot = model(names)
const [game1, later] = [(n: number) => n === 1, (n: number) => n > 1]

score('two-step (older)', twoStep)
score('(a) random', test.map(() => arrangements.map(() => 1 / arrangements.length)))
score('(b) habits', model(HABITS).odds)
score('(c) no series', still.odds)
score('(d) everything', full.odds)
score('(c) with slot', model(names.filter(n => !seriesNames.includes(n))).odds)
score('(d) with slot', withSlot.odds)
score('ablation: per-Pokémon only', model(ownOnly).odds)
score('ablation: per-Pokémon + series', model([...ownOnly, ...seriesNames]).odds)
for (const [label, keep] of [['game 1', game1], ['games 2-3', later]] as const) {
  score(`two-step, ${label}`, twoStep, keep)
  score(`(c), ${label}`, still.odds, keep)
  score(`(d), ${label}`, full.odds, keep)
}
console.log('\nheld-out sides')
console.table(report)

const round = (x: number) => Math.round(x * 1000) / 1000
const errors = full.errors()
console.log('\n(d) weights, the model written')
console.table(Object.fromEntries(noSlot.map((name, i) => [name, {
  'weight': round(full.w[i]!),
  '± se': round(errors[i]!),
  'options': percent(nonZero[names.indexOf(name)]! / trainingOptions),
}])))
const slotErrors = withSlot.errors()
console.log(`slot, fitted in (d) with slot only: ${names.flatMap((n, i) => (n.endsWith(' slot') ? [`${n} ${round(withSlot.w[i]!)} ± ${round(slotErrors[i]!)}`] : [])).join(', ')}`)

const weights = Object.fromEntries(noSlot.map((name, i) => [name, full.w[i]]))
writeFileSync(new URL('../.replays/bring.json', import.meta.url), JSON.stringify({ weights, rates: leadRates }) + '\n')
console.log('wrote .replays/bring.json')

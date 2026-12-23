// Learns which four players bring and which two lead: a conditional logit over the sets of four of
// their six, then over the pairs among the four, from the cached bo3 replays (pnpm replays).
// Writes both models to .replays/bring.json. The bot does not use them.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { toID } from '@smogon/calc'
import { features, readChoices } from '../shared/bring'
import type { BringFeature, Choice } from '../shared/bring'
import type { Spread } from '../shared/sheets'
import { dot, heldOut, invert } from './fit'
import { readReplays } from './replays.mjs'

/** `sets` holds the members of each option, `x` its row: the sum of theirs. */
interface Sample { x: number[][], sets: number[][], picked: number }
type Row = ReturnType<typeof features>[number]
interface Side extends Choice { rows: Row[] }
interface Game { series: string, test: boolean, sides: Side[] }
type Rates = Record<string, number>
const L2 = 1e-4
/** As in scripts/policy.ts. */
const MIN_CHANCES = 15

// shortcut: probabilities, slope, fit and standardErrors are those of scripts/policy.ts, which runs
// on import; move them to fit.ts once the branches that share that file are merged.
function probabilities(w: number[], x: number[][]) {
  const scores = x.map(row => dot(w, row))
  const top = Math.max(...scores)
  const odds = scores.map(s => Math.exp(s - top))
  const total = odds.reduce((sum, v) => sum + v, 0)
  return odds.map(v => v / total)
}

/** The gradient of one choice's log loss: the expected features minus the picked ones. */
function slope(w: number[], { x, picked }: Sample) {
  const p = probabilities(w, x)
  return w.map((_, i) => x.reduce((sum, row, o) => sum + p[o]! * row[i]!, 0) - x[picked]![i]!)
}

/** Gradient descent with momentum, restarted whenever it points uphill. */
function fit(samples: Sample[]) {
  let w = samples[0]!.x[0]!.map(() => 0)
  let ahead = w
  let momentum = 1
  const step = 1 / (samples.reduce((sum, s) => sum + Math.max(...s.x.map(row => dot(row, row))), 0) / samples.length + L2)
  for (let iterations = 1; iterations <= 100_000; iterations++) {
    const gradient = ahead.map(v => L2 * v)
    for (const sample of samples) {
      const g = slope(ahead, sample)
      for (let i = 0; i < g.length; i++) gradient[i]! += g[i]! / samples.length
    }
    if (gradient.every(g => Math.abs(g) < 1e-5)) return ahead
    const next = ahead.map((v, i) => v - step * gradient[i]!)
    const uphill = dot(gradient, next.map((v, i) => v - w[i]!)) > 0
    const following = uphill ? 1 : (1 + Math.sqrt(1 + 4 * momentum ** 2)) / 2
    ahead = uphill ? next : next.map((v, i) => v + (momentum - 1) / following * (v - w[i]!))
    momentum = following
    w = next
  }
  throw new Error('gradient descent did not converge')
}

/** Standard error of each weight, clustered: here by series, whose games repeat the same choice. */
function standardErrors(w: number[], clusters: Sample[][]) {
  const count = clusters.reduce((sum, c) => sum + c.length, 0)
  const hessian = w.map((_, i) => w.map((_, j) => (i === j ? L2 : 0)))
  const scores = clusters.map((samples) => {
    const score = w.map(() => 0)
    for (const sample of samples) {
      const p = probabilities(w, sample.x)
      const g = slope(w, sample)
      const mean = w.map((_, i) => g[i]! + sample.x[sample.picked]![i]!)
      for (let i = 0; i < w.length; i++) {
        score[i]! += g[i]! / count
        for (let j = 0; j < w.length; j++) {
          hessian[i]![j]! += (sample.x.reduce((sum, row, o) => sum + p[o]! * row[i]! * row[j]!, 0) - mean[i]! * mean[j]!) / count
        }
      }
    }
    return score
  })
  return invert(hessian).map(row => Math.sqrt(scores.reduce((sum, s) => sum + dot(row, s) ** 2, 0)))
}

const combinations = (list: number[], k: number): number[][] =>
  k === 0 ? [[]] : list.flatMap((v, i) => combinations(list.slice(i + 1), k - 1).map(rest => [v, ...rest]))
const overlap = (a: number[], b: number[]) => a.filter(v => b.includes(v)).length

// Written by `pnpm spreads`.
const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

const counts: Record<string, number> = {}
const count = (label: string) => (counts[label] = (counts[label] ?? 0) + 1)
let unreadable = 0
const games = readReplays('gen9championsvgc2026regmdbo3').flatMap(({ players, log }): Game[] => {
  const choices = readChoices(log, spreads)
  if (!choices) {
    unreadable++
    return []
  }
  const { p1, p2 } = choices
  const sides = [[p1, p2], [p2, p1]].flatMap(([own, foe]) => {
    const { six, shown, lead } = own!
    if (six.length !== 6 || shown.includes(-1) || shown.length > 4) {
      count('left out: not six on the sheet, more than four shown or a Pokémon not on it')
      return []
    }
    if (lead.length < 2) {
      count('left out: no two leads')
      return []
    }
    count(`${shown.length} shown`)
    return [{ ...own!, rows: features(six, foe!.six) }]
  })
  return [{ series: players.map(toID).sort().join(' '), test: heldOut(players), sides }]
})

console.log(`games: ${games.length} with both sheets, ${unreadable} without`)
console.log(`sides (two per game): ${Object.entries(counts).sort().map(([label, n]) => `${label} ${n}`).join('; ')}`)
console.log(`bring model: sides with four shown. lead model: trained on all sides kept, over the pairs among those shown; judged on four shown.`)

/** How often a species was picked when it could be. Rare species fall back to the rate across all, ''. */
function habitRates(sides: Side[], chances: (s: Side) => number[], picks: (s: Side) => number[]): Rates {
  const seen: Record<string, number> = {}
  const taken: Record<string, number> = {}
  for (const side of sides) {
    for (const i of chances(side)) {
      for (const species of [side.six[i]!.species, '']) {
        seen[species] = (seen[species] ?? 0) + 1
        taken[species] = (taken[species] ?? 0) + Number(picks(side).includes(i))
      }
    }
  }
  return Object.fromEntries(Object.entries(seen).filter(([, n]) => n >= MIN_CHANCES).map(([key, n]) => [key, taken[key]! / n]))
}

const percent = (x: number) => `${(100 * x).toFixed(1)}%`

function model(label: string, k: number, pool: (s: Side) => number[], picks: (s: Side) => number[]) {
  // A side that showed fewer than four would inflate the rates: its leads are sure to be seen, the rest not.
  const habits = habitRates(games.filter(g => !g.test).flatMap(g => g.sides).filter(s => s.shown.length === 4), pool, picks)
  const names = ['habit', ...Object.keys(games[0]!.sides[0]!.rows[0]!)] as ('habit' | BringFeature)[]

  const sample = (side: Side): Sample => {
    const rows = side.rows.map((row, i) => [Math.log((habits[side.six[i]!.species] ?? habits['']!) + 0.01), ...Object.values(row)])
    const sets = combinations(pool(side).toSorted((a, b) => a - b), k)
    const sums = sets.map(set => names.map((_, f) => set.reduce((sum, i) => sum + rows[i]![f]!, 0)))
    // Taking the mean row away changes no probability and lets the descent take longer steps.
    const centre = names.map((_, f) => sums.reduce((sum, row) => sum + row[f]!, 0) / sums.length)
    const picked = picks(side)
    return { x: sums.map(row => row.map((v, f) => v - centre[f]!)), sets, picked: sets.findIndex(set => overlap(set, picked) === k) }
  }
  // A choice with a single option says nothing.
  const usable = (side: Side) => picks(side).length === k && pool(side).length > k
  const clusters = new Map<string, Sample[]>()
  for (const { series, sides } of games.filter(g => !g.test)) {
    clusters.set(series, [...clusters.get(series) ?? [], ...sides.filter(usable).map(sample)])
  }
  const train = [...clusters.values()].flat()
  const test = games.filter(g => g.test).flatMap(g => g.sides).filter(s => s.shown.length === 4).map(sample)
  console.log(`\n${label}: ${train.length} training choices from ${clusters.size} series, ${test.length} held out`)

  /** Tied best options share the hit, so all-zero weights give the random guess. */
  function judge(name: string, w: number[], samples: Sample[]) {
    let right = 0
    let all = 0
    let loss = 0
    for (const { x, sets, picked } of samples) {
      const p = probabilities(w, x)
      const top = Math.max(...p)
      const best = sets.filter((_, o) => p[o]! > top - 1e-12)
      for (const set of best) {
        const hit = overlap(set, sets[picked]!)
        right += hit / best.length / samples.length
        all += Number(hit === k) / best.length / samples.length
      }
      loss -= Math.log(p[picked]!) / samples.length
    }
    console.log(`${name}: ${right.toFixed(3)} of ${k} right, all ${k} right ${percent(all)}, log loss ${loss.toFixed(4)}`)
  }

  const habitOnly = (s: Sample): Sample => ({ ...s, x: s.x.map(row => [row[0]!]) })
  judge('(a) random', names.map(() => 0), test)
  judge('(b) habit', fit(train.map(habitOnly)), test.map(habitOnly))
  const w = fit(train)
  judge('(c) full', w, test)

  const errors = standardErrors(w, [...clusters.values()])
  console.table(Object.fromEntries(names.map((name, i) => [name, {
    'weight': Math.round(w[i]! * 1000) / 1000,
    '± se': Math.round(errors[i]! * 1000) / 1000,
  }])))
  return { weights: Object.fromEntries(names.map((name, i) => [name, w[i]])), habits }
}

const bring = model('bring', 4, s => s.six.map((_, i) => i), s => s.shown)
const lead = model('lead', 2, s => s.shown, s => s.lead)
writeFileSync(new URL('../.replays/bring.json', import.meta.url), JSON.stringify({ bring, lead }) + '\n')
console.log('wrote .replays/bring.json')

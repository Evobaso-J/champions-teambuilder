// Learns which move a player picks, given the position: a conditional logit over the options of every
// move choice in the cached bo3 replays (pnpm replays). Writes the model to .replays/policy.json,
// or with --save to shared/policy.json, the one the bot plays with. --pair (implied by --save) also
// fits the two choices of a side together and compares that with picking each alone.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { features, habitKey, pairFeatures, readDecisions } from '../shared/policy'
import type { Decision, Habits, PairFeature, PolicyFeature } from '../shared/policy'
import type { Spread } from '../shared/sheets'
import { dex } from '../shared/showdown'
import { dot, heldOut, invert } from './fit'
import { readReplays } from './replays.mjs'

/** `x` holds one row of features per option. */
interface Choice { x: number[][], picked: number }
interface Sample extends Choice { decision: Decision }
const L2 = 1e-4
/** A rate over fewer chances than this is noise, as in scripts/replay-stats.mjs. */
const MIN_CHANCES = 15

/** How often each move was picked when it was there to pick, by species and overall. */
function habitRates(decisions: Decision[]): Habits {
  const chances: Record<string, number> = {}
  const picks: Record<string, number> = {}
  for (const { actor, options, picked } of decisions) {
    for (const move of actor.moves) {
      for (const species of [actor.base, '']) {
        const key = habitKey(species, move, actor.firstTurn)
        chances[key] = (chances[key] ?? 0) + 1
        picks[key] = (picks[key] ?? 0) + Number(options[picked]!.move === move)
      }
    }
  }
  return Object.fromEntries(Object.entries(chances).filter(([, n]) => n >= MIN_CHANCES).map(([key, n]) => [key, picks[key]! / n]))
}

function probabilities(w: number[], x: number[][]) {
  const scores = x.map(row => dot(w, row))
  const top = Math.max(...scores)
  const odds = scores.map(s => Math.exp(s - top))
  const total = odds.reduce((sum, v) => sum + v, 0)
  return odds.map(v => v / total)
}

/** The gradient of one decision's log loss: the expected features minus the picked ones. */
function slope(w: number[], { x, picked }: Choice) {
  const p = probabilities(w, x)
  return w.map((_, i) => x.reduce((sum, row, o) => sum + p[o]! * row[i]!, 0) - x[picked]![i]!)
}

/** Gradient descent with momentum, restarted whenever it points uphill. */
function fit(samples: Choice[], start = samples[0]!.x[0]!.map(() => 0)) {
  let w = start
  let ahead = w
  let momentum = 1
  // The loss is no more curved than the mean of each decision's largest squared row.
  const step = 1 / (samples.reduce((sum, s) => sum + Math.max(...s.x.map(row => dot(row, row))), 0) / samples.length + L2)
  for (let iterations = 1; iterations <= 100_000; iterations++) {
    const gradient = ahead.map(v => L2 * v)
    for (const sample of samples) {
      const g = slope(ahead, sample)
      for (let i = 0; i < g.length; i++) gradient[i]! += g[i]! / samples.length
    }
    if (gradient.every(g => Math.abs(g) < 1e-5)) return { w: ahead, iterations }
    const next = ahead.map((v, i) => v - step * gradient[i]!)
    const uphill = dot(gradient, next.map((v, i) => v - w[i]!)) > 0
    const following = uphill ? 1 : (1 + Math.sqrt(1 + 4 * momentum ** 2)) / 2
    ahead = uphill ? next : next.map((v, i) => v + (momentum - 1) / following * (v - w[i]!))
    momentum = following
    w = next
  }
  throw new Error('gradient descent did not converge')
}

/** Standard error of each weight, clustered by game as in scripts/train.ts. */
function standardErrors(w: number[], games: Choice[][]) {
  const count = games.reduce((sum, g) => sum + g.length, 0)
  const hessian = w.map((_, i) => w.map((_, j) => (i === j ? L2 : 0)))
  const scores = games.map((samples) => {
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

// Written by `pnpm spreads`.
const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
const spreads: Record<string, Spread> = existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {}

const skipped: Record<string, number> = {}
let unreadable = 0
const games = readReplays('gen9championsvgc2026regmdbo3').flatMap(({ players, log }) => {
  const game = readDecisions(log, spreads)
  if (!game) {
    unreadable++
    return []
  }
  for (const [reason, n] of Object.entries(game.skipped)) skipped[reason] = (skipped[reason] ?? 0) + n
  return [{ test: heldOut(players), decisions: game.decisions }]
})
const habits = habitRates(games.filter(g => !g.test).flatMap(g => g.decisions))
let names: PolicyFeature[] = []
const sampled = games.map(({ test, decisions }) => ({
  test,
  samples: decisions.map((decision): Sample => {
    const rows = decision.options.map(o => features(decision.position, decision.actor, o, habits))
    names = Object.keys(rows[0]!) as PolicyFeature[]
    return { x: rows.map(r => Object.values(r)), picked: decision.picked, decision }
  }),
}))
const trained = sampled.filter(g => !g.test).map(g => g.samples)
const train = trained.flat()
const test = sampled.filter(g => g.test).flatMap(g => g.samples)

console.log(`logs skipped without both sheets or a winner: ${unreadable}`)
console.log(`choices left out: ${Object.entries(skipped).map(([reason, n]) => `${reason} ${n}`).join(', ')}`)
console.log(`train: ${trained.length} games, ${train.length} decisions`)
console.log(`held out: ${sampled.length - trained.length} games, ${test.length} decisions, ${(test.reduce((sum, s) => sum + s.x.length, 0) / test.length).toFixed(2)} options on average`)

const percent = (x: number) => `${(100 * x).toFixed(1)}%`
/** Tied best options share the hit. */
function hit(p: number[], picked: number) {
  const top = Math.max(...p)
  return p[picked] === top ? 1 / p.filter(v => v === top).length : 0
}
function judge(label: string, w: number[], samples: Sample[]) {
  let right = 0
  let loss = 0
  for (const { x, picked } of samples) {
    const p = probabilities(w, x)
    right += hit(p, picked) / samples.length
    loss -= Math.log(p[picked]!) / samples.length
  }
  console.log(`${label}: top-1 ${percent(right)}, log loss ${loss.toFixed(4)}`)
}

/** Fits on these features alone and judges on the held-out decisions. */
function model(label: string, used: PolicyFeature[]) {
  const only = (s: Sample): Sample => ({ ...s, x: s.x.map(row => used.map(k => row[names.indexOf(k)]!)) })
  const { w, iterations } = fit(train.map(only))
  judge(`${label} (${iterations} iterations)`, w, test.map(only))
  return w
}

judge('(a) uniform', names.map(() => 0), test)
model('(b) habit', ['habit'])
model('(c) habit + dmg + ko', ['habit', 'dmg', 'ko'])
const w = model('(d) full', names)

const stalling = (s: Sample) => !!dex.moves.get(s.decision.options[s.picked]!.move).stallingMove
const category = (s: Sample) => dex.moves.get(s.decision.options[s.picked]!.move).category
for (const [label, keep] of [
  ['first turn out', (s: Sample) => s.decision.actor.firstTurn],
  ['later turns', (s: Sample) => !s.decision.actor.firstTurn],
  ['picked a damaging move', (s: Sample) => category(s) !== 'Status'],
  ['picked a stalling move', stalling],
  ['picked another status move', (s: Sample) => category(s) === 'Status' && !stalling(s)],
] as const) {
  const part = test.filter(keep)
  judge(`(d) ${label}, ${part.length} decisions`, w, part)
}

const errors = standardErrors(w, trained)
const options = train.flatMap(s => s.x)
console.table(Object.fromEntries(names.map((name, i) => [name, {
  'weight': Math.round(w[i]! * 1000) / 1000,
  '± se': Math.round(errors[i]! * 1000) / 1000,
  'options': percent(options.filter(row => row[i] !== 0).length / options.length),
}])))

/** The turns of a game: the decisions that share a position, one or two of them. */
function turns(samples: Sample[]) {
  const byPosition = new Map<Decision['position'], Sample[]>()
  for (const s of samples) byPosition.set(s.decision.position, [...byPosition.get(s.decision.position) ?? [], s])
  return [...byPosition.values()]
}

const halves = ({ x, decision }: Sample) => x.map((row, o) => ({
  option: decision.options[o]!,
  x: Object.fromEntries(names.map((name, i) => [name, row[i]!])) as Record<PolicyFeature, number>,
}))

/**
 * A turn as one choice among pairs of options: the two rows of features summed, then what the pair does.
 * A lone decision stays as it is, with no pair features.
 */
function joint([a, b]: Sample[], pairNames: PairFeature[]): Choice {
  if (!b) return { x: a!.x.map(row => [...row, ...pairNames.map(() => 0)]), picked: a!.picked }
  const second = halves(b)
  return {
    x: halves(a!).flatMap((one, i) => second.map((two, j) => {
      const together = pairFeatures(one, two)
      return [...a!.x[i]!.map((v, k) => v + b.x[j]![k]!), ...pairNames.map(name => together[name])]
    })),
    picked: a!.picked * b.x.length + b.picked,
  }
}

/** Fits the pair model on the training turns, reports it against the two choices taken alone, and returns its weights. */
function pairModel() {
  const first = sampled.flatMap(g => turns(g.samples)).find(t => t.length === 2)!
  const pairNames = Object.keys(pairFeatures(halves(first[0]!)[0]!, halves(first[1]!)[0]!)) as PairFeature[]
  const games = sampled.filter(g => !g.test).map(g => turns(g.samples).map(t => ({ two: t.length === 2, ...joint(t, pairNames) })))
  const { w: both, iterations } = fit(games.flat(), [...w, ...pairNames.map(() => 0)])

  const held = sampled.filter(g => g.test).flatMap(g => turns(g.samples)).filter(t => t.length === 2)
  const totals = { independent: { right: 0, loss: 0, each: 0 }, joint: { right: 0, loss: 0, each: 0 } }
  let pairs = 0
  for (const turn of held) {
    const [a, b] = turn as [Sample, Sample]
    const choice = joint(turn, pairNames)
    const n = b.x.length
    pairs += choice.x.length / held.length
    const pb = probabilities(w, b.x)
    const models = {
      independent: probabilities(w, a.x).flatMap(p => pb.map(q => p * q)),
      joint: probabilities(both, choice.x),
    }
    for (const key of ['independent', 'joint'] as const) {
      const p = models[key]
      const total = totals[key]
      total.right += hit(p, choice.picked) / held.length
      total.loss -= Math.log(p[choice.picked]!) / held.length
      // Each partner's own odds: the pairs summed over the other one.
      const one = a.x.map((_, i) => p.slice(i * n, (i + 1) * n).reduce((sum, v) => sum + v, 0))
      const two = b.x.map((_, j) => a.x.reduce((sum, _, i) => sum + p[i * n + j]!, 0))
      total.each += (hit(one, a.picked) + hit(two, b.picked)) / 2 / held.length
    }
  }
  console.log(`\nheld out turns with two choices: ${held.length}, ${pairs.toFixed(2)} pairs on average`)
  for (const [label, { right, loss, each }] of [['(a) independent', totals.independent], [`(b) joint (${iterations} iterations)`, totals.joint]] as const) {
    console.log(`${label}: both right ${percent(right)}, log loss per turn ${loss.toFixed(4)}, per-Pokémon top-1 ${percent(each)}`)
  }
  const errors = standardErrors(both, games)
  const rows = games.flat().filter(t => t.two).flatMap(t => t.x)
  console.table(Object.fromEntries(pairNames.map((name, i) => [name, {
    'weight': Math.round(both[names.length + i]! * 1000) / 1000,
    '± se': Math.round(errors[names.length + i]! * 1000) / 1000,
    'pairs': percent(rows.filter(row => row[names.length + i] !== 0).length / rows.length),
  }])))
  return {
    weights: Object.fromEntries(names.map((name, i) => [name, both[i]])),
    together: Object.fromEntries(pairNames.map((name, i) => [name, both[names.length + i]])),
  }
}

const save = process.argv.includes('--save')
// Saving always refits the pairs, so the bot's two sets of weights come from the same replays.
const pair = save || process.argv.includes('--pair') ? pairModel() : undefined

const out = save ? 'shared/policy.json' : pair ? '.replays/policy-pair.json' : '.replays/policy.json'
writeFileSync(new URL(`../${out}`, import.meta.url), JSON.stringify({ weights: Object.fromEntries(names.map((name, i) => [name, w[i]])), habits, pair }) + '\n')
console.log(`wrote ${out}`)

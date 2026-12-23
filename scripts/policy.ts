// Learns which move a player picks, given the position: a conditional logit over the options of every
// move choice in the cached bo3 replays (pnpm replays). Writes the model to .replays/policy.json,
// or with --save to shared/policy.json, the one the bot plays with.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { features, habitKey, readDecisions, switchFeatures } from '../shared/policy'
import type { Decision, Habits, PolicyFeature } from '../shared/policy'
import type { Spread } from '../shared/sheets'
import { dex } from '../shared/showdown'
import { dot, heldOut, invert } from './fit'
import { readReplays } from './replays.mjs'

/** `x` holds one row of features per option. */
interface Sample { x: number[][], picked: number, decision: Decision }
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
function slope(w: number[], { x, picked }: Sample) {
  const p = probabilities(w, x)
  return w.map((_, i) => x.reduce((sum, row, o) => sum + p[o]! * row[i]!, 0) - x[picked]![i]!)
}

/** Gradient descent with momentum, restarted whenever it points uphill. */
function fit(samples: Sample[]) {
  let w = samples[0]!.x[0]!.map(() => 0)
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
function standardErrors(w: number[], games: Sample[][]) {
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

const percent = (x: number) => `${(100 * x).toFixed(1)}%`
/** Tied best options share the hit. */
function hit(p: number[], picked: number) {
  const top = Math.max(...p)
  return p[picked] === top ? 1 / p.filter(v => v === top).length : 0
}

if (process.argv.includes('--switch')) {
  switchReport()
  process.exit()
}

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

const out = process.argv.includes('--save') ? 'shared/policy.json' : '.replays/policy.json'
writeFileSync(new URL(`../${out}`, import.meta.url), JSON.stringify({ weights: Object.fromEntries(names.map((name, i) => [name, w[i]])), habits }) + '\n')
console.log(`wrote ${out}`)

/** How often each species switched out of its turns on the field, and all of them under ''. */
function switchRates(fielded: string[], decisions: Decision[]): Record<string, number> {
  const chances: Record<string, number> = {}
  const picks: Record<string, number> = {}
  for (const species of fielded) {
    for (const key of [species, '']) chances[key] = (chances[key] ?? 0) + 1
  }
  for (const { actor, options, picked } of decisions) {
    if (!options[picked]!.switchTo) continue
    for (const key of [actor.base, '']) picks[key] = (picks[key] ?? 0) + 1
  }
  return Object.fromEntries(Object.entries(chances).filter(([, n]) => n >= MIN_CHANCES).map(([key, n]) => [key, (picks[key] ?? 0) / n]))
}

/** `--switch`: the same model with switching out among the options, written to .replays/policy-switch.json. */
function switchReport() {
  const skipped: Record<string, number> = {}
  const switches: Record<string, number> = {}
  const add = (to: Record<string, number>, from: Record<string, number>) => {
    for (const [reason, n] of Object.entries(from)) to[reason] = (to[reason] ?? 0) + n
  }
  const games = readReplays('gen9championsvgc2026regmdbo3').flatMap(({ players, log }) => {
    const game = readDecisions(log, spreads, true)
    if (!game) return []
    add(skipped, game.skipped)
    add(switches, game.switches)
    return [{ test: heldOut(players), ...game }]
  })
  const training = games.filter(g => !g.test)
  const moved = (d: Decision) => !d.options[d.picked]!.switchTo
  // Move pick rates are over the turns it moved, as without switches.
  const habits = habitRates(training.flatMap(g => g.decisions.filter(moved)))
  const rates = switchRates(training.flatMap(g => g.fielded), training.flatMap(g => g.decisions))
  let names: string[] = []
  const sampled = games.map(({ test, decisions }) => ({
    test,
    samples: decisions.map((decision): Sample => {
      const { position, actor, options, picked } = decision
      const moves = options.map(o => (o.switchTo ? undefined : features(position, actor, o, habits)))
      const zero = Object.fromEntries(Object.keys(moves[0]!).map(k => [k, 0]))
      const rows = options.map((o, i) => ({ ...(moves[i] ?? zero), ...switchFeatures(position, actor, o, rates) }))
      names = Object.keys(rows[0]!)
      return { x: rows.map(r => Object.values(r)), picked, decision }
    }),
  }))
  const trained = sampled.filter(g => !g.test).map(g => g.samples)
  const train = trained.flat()
  const test = sampled.filter(g => g.test).flatMap(g => g.samples)
  const realSwitches = test.filter(s => !moved(s.decision))

  const list = (counts: Record<string, number>) => Object.entries(counts).map(([reason, n]) => `${reason} ${n}`).join(', ')
  console.log(`switches after the leads: ${list(switches)}`)
  console.log(`choices left out: ${list(skipped)}`)
  console.log(`train: ${trained.length} games, ${train.length} decisions, of which ${train.filter(s => !moved(s.decision)).length} switches`)
  console.log(`held out: ${sampled.length - trained.length} games, ${test.length} decisions, of which ${realSwitches.length} switches, ${(test.reduce((sum, s) => sum + s.x.length, 0) / test.length).toFixed(2)} options on average`)

  const judge = (label: string, w: number[], samples: Sample[]) => {
    let right = 0
    let loss = 0
    for (const { x, picked } of samples) {
      const p = probabilities(w, x)
      right += hit(p, picked) / samples.length
      loss -= Math.log(p[picked]!) / samples.length
    }
    console.log(`${label}: top-1 ${percent(right)}, log loss ${loss.toFixed(4)}`)
  }
  const model = (label: string, used: string[]) => {
    const only = (s: Sample): Sample => ({ ...s, x: s.x.map(row => used.map(k => row[names.indexOf(k)]!)) })
    const { w, iterations } = fit(train.map(only))
    judge(`${label} (${iterations} iterations)`, w, test.map(only))
    return w
  }
  judge('(a) uniform', names.map(() => 0), test)
  model('(b) move model + switch + switchHabit', names.filter(k => !k.startsWith('switch') || k === 'switch' || k === 'switchHabit'))
  const w = model('(c) everything', names)

  // A switch is predicted when the likeliest option is one, whoever comes in.
  const predicted = (s: Sample) => {
    const p = probabilities(w, s.x)
    return !!s.decision.options[p.indexOf(Math.max(...p))]!.switchTo
  }
  const called = test.filter(predicted)
  const caught = realSwitches.filter(predicted).length
  console.log(`(c) switch recall ${percent(caught / realSwitches.length)} (${caught} of ${realSwitches.length}), precision ${percent(caught / called.length)} (${caught} of ${called.length})`)
  judge(`(c) move decisions, ${test.length - realSwitches.length}`, w, test.filter(s => moved(s.decision)))
  judge(`(c) switch decisions, ${realSwitches.length}`, w, realSwitches)

  const errors = standardErrors(w, trained)
  const options = train.flatMap(s => s.x)
  console.table(Object.fromEntries(names.map((name, i) => [name, {
    'weight': Math.round(w[i]! * 1000) / 1000,
    '± se': Math.round(errors[i]! * 1000) / 1000,
    'options': percent(options.filter(row => row[i] !== 0).length / options.length),
  }])))
  writeFileSync(new URL('../.replays/policy-switch.json', import.meta.url), JSON.stringify({ weights: Object.fromEntries(names.map((name, i) => [name, w[i]])), habits, switchHabits: rates }) + '\n')
  console.log('wrote .replays/policy-switch.json')
}

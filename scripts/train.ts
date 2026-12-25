// Learns the weights of a position from real games: a logistic regression on who won, over the
// position at the start of every turn of the cached bo3 replays (pnpm replays).
// Writes a candidate to .replays/weights.json, or to the file the bot plays with: --out=shared/weights.json.
// Usage: pnpm train [--out=file.json]
import { writeFileSync } from 'node:fs'
import { FEATURES, readPositions, vector } from '../shared/positions'
import type { Weights } from '../shared/positions'
import current from '../shared/weights.json'
import { dot, heldOut, invert } from './fit'
import { BO3 } from './regulation.mjs'
import { readReplays } from './replays.mjs'

interface Sample { x: number[], y: number }
const L2 = 1e-4
/** Below this many training positions a learned weight is noise. */
const ENOUGH = 200

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

/**
 * Logistic regression without intercept, by Newton's method. The loss is convex, so it ends where
 * gradient descent did, in a few steps where that took half an hour.
 */
function fit(samples: Sample[]) {
  let w = samples[0]!.x.map(() => 0)
  for (let iterations = 1; iterations <= 100; iterations++) {
    const gradient = w.map(v => L2 * v)
    const hessian = w.map((_, i) => w.map((_, j) => (i === j ? L2 : 0)))
    for (const { x, y } of samples) {
      const p = sigmoid(dot(w, x))
      const error = (p - y) / samples.length
      const curve = p * (1 - p) / samples.length
      for (let i = 0; i < w.length; i++) {
        if (!x[i]) continue
        gradient[i]! += error * x[i]!
        for (let j = 0; j < w.length; j++) hessian[i]![j]! += curve * x[i]! * x[j]!
      }
    }
    if (gradient.every(g => Math.abs(g) < 1e-6)) return { w, iterations }
    const step = invert(hessian).map(row => dot(row, gradient))
    w = w.map((v, i) => v - step[i]!)
  }
  throw new Error('the fit did not converge')
}

/**
 * Standard error of each fitted weight. Positions of one game share its winner, so the inverse Hessian
 * is wrapped around the gradients summed per game (cluster-robust): alone it would be far too small.
 */
function standardErrors(w: number[], games: Sample[][]) {
  const count = games.reduce((sum, g) => sum + g.length, 0)
  const hessian = w.map((_, i) => w.map((_, j) => (i === j ? L2 : 0)))
  const scores = games.map((samples) => {
    const score = w.map(() => 0)
    for (const { x, y } of samples) {
      const p = sigmoid(dot(w, x))
      for (let i = 0; i < w.length; i++) {
        score[i]! += (p - y) * x[i]! / count
        for (let j = 0; j < w.length; j++) hessian[i]![j]! += p * (1 - p) * x[i]! * x[j]! / count
      }
    }
    return score
  })
  return invert(hessian).map(row => Math.sqrt(scores.reduce((sum, s) => sum + dot(row, s) ** 2, 0)))
}

const games = readReplays(BO3).flatMap(({ players, log }) => {
  const game = readPositions(log)
  if (!game) return []
  const test = heldOut(players)
  const samples = game.turns.map(({ p1, p2 }): Sample => {
    const theirs = vector(p2)
    return { x: vector(p1).map((v, i) => v - theirs[i]!), y: game.winner === 'p1' ? 1 : 0 }
  })
  return [{ test, samples }]
})
const train = games.filter(g => !g.test).flatMap(g => g.samples)
const test = games.filter(g => g.test).flatMap(g => g.samples)
console.log(`train: ${games.filter(g => !g.test).length} games, ${train.length} positions`)
console.log(`test: ${games.filter(g => g.test).length} games, ${test.length} positions`)

const { w, iterations } = fit(train)
const errors = standardErrors(w, games.filter(g => !g.test).map(g => g.samples))
console.log(`converged in ${iterations} iterations`)
const hp = w[FEATURES.indexOf('hp')]!
if (hp <= 0) throw new Error(`HP got a weight of ${hp}: no unit to rescale by`)

const seen = FEATURES.map((_, i) => train.filter(s => s.x[i] !== 0).length)
const learned = Object.fromEntries(FEATURES.map((name, i) =>
  [name, seen[i]! < ENOUGH ? current[name] : Math.round(w[i]! / hp * 1000) / 1000])) as Weights

console.table(Object.fromEntries(FEATURES.map((name, i) =>
  [name, { 'current': current[name], 'learned': learned[name], '± se': seen[i]! < ENOUGH ? '' : Math.round(errors[i]! / hp * 1000) / 1000, 'positions': seen[i], 'note': seen[i]! < ENOUGH ? 'kept current' : '' }])))

// Both sets of weights are judged the same way: only their scale is fitted, on the training games.
for (const [label, weights] of [['current', current], ['learned', learned]] as const) {
  const score = ({ x, y }: Sample): Sample => ({ x: [dot(x, FEATURES.map(k => weights[k]))], y })
  const scale = fit(train.map(score)).w
  let loss = 0
  let right = 0
  for (const { x, y } of test.map(score)) {
    const p = sigmoid(dot(scale, x))
    loss -= Math.log(y ? p : 1 - p) / test.length
    right += (p === 0.5 ? 0.5 : Number((p > 0.5) === (y === 1))) / test.length
  }
  console.log(`${label}: log loss ${loss.toFixed(4)}, accuracy ${(100 * right).toFixed(1)}%`)
}

const out = process.argv.find(a => a.startsWith('--out='))?.slice('--out='.length)
writeFileSync(out ?? new URL('../.replays/weights.json', import.meta.url), JSON.stringify(learned, null, 2) + '\n')
console.log(`wrote ${out ?? '.replays/weights.json'}`)

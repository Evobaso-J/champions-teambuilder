// Learns the weights of a position from real games: a logistic regression on who won, over the
// position at the start of every turn of the cached bo3 replays (pnpm replays).
// Writes a candidate to .replays/weights.json; shared/weights.json is not touched.
// Usage: pnpm train [--out=file.json]
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { toID } from '@smogon/calc'
import { FEATURES, readPositions, vector } from '../shared/positions'
import type { Weights } from '../shared/positions'
import handSet from '../shared/weights.json'
import { readReplays } from './replays.mjs'

interface Sample { x: number[], y: number }
const L2 = 1e-4
/** Below this many training positions a learned weight is noise. */
const ENOUGH = 200

const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z))

/** Logistic regression without intercept, by gradient descent. */
function fit(samples: Sample[]) {
  const w = samples[0]!.x.map(() => 0)
  // A step this short cannot overshoot: the loss is no more curved than a quarter of the mean squared norm.
  const step = 1 / (samples.reduce((sum, s) => sum + dot(s.x, s.x), 0) / samples.length / 4 + L2)
  for (let iterations = 1; iterations <= 200_000; iterations++) {
    const gradient = w.map(v => L2 * v)
    for (const { x, y } of samples) {
      const error = (sigmoid(dot(w, x)) - y) / samples.length
      for (let i = 0; i < w.length; i++) gradient[i]! += error * x[i]!
    }
    for (let i = 0; i < w.length; i++) w[i]! -= step * gradient[i]!
    if (gradient.every(g => Math.abs(g) < 1e-6)) return { w, iterations }
  }
  throw new Error('gradient descent did not converge')
}

/** Inverse of a symmetric positive definite matrix, by Gauss-Jordan elimination. */
function invert(m: number[][]) {
  const a = m.map((row, i) => [...row, ...row.map((_, j) => Number(i === j))])
  for (let i = 0; i < a.length; i++) {
    const pivot = a[i]![i]!
    a[i] = a[i]!.map(v => v / pivot)
    for (let r = 0; r < a.length; r++) {
      const factor = a[r]![i]!
      if (r !== i) a[r] = a[r]!.map((v, j) => v - factor * a[i]![j]!)
    }
  }
  return a.map(row => row.slice(a.length))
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

const games = readReplays('gen9championsvgc2026regmdbo3').flatMap(({ players, log }) => {
  const game = readPositions(log)
  if (!game) return []
  // All games between two players land on the same side, so a bo3 series is never split.
  const pair = players.map(toID).sort().join(' ')
  const test = createHash('sha1').update(pair).digest().readUInt32BE() % 5 === 0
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
  [name, seen[i]! < ENOUGH ? handSet[name] : Math.round(w[i]! / hp * 1000) / 1000])) as Weights

console.table(Object.fromEntries(FEATURES.map((name, i) =>
  [name, { 'hand-set': handSet[name], 'learned': learned[name], '± se': seen[i]! < ENOUGH ? '' : Math.round(errors[i]! / hp * 1000) / 1000, 'positions': seen[i], 'note': seen[i]! < ENOUGH ? 'kept hand-set' : '' }])))

// Both sets of weights are judged the same way: only their scale is fitted, on the training games.
for (const [label, weights] of [['hand-set', handSet], ['learned', learned]] as const) {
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

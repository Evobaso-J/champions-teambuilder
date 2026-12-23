// What the fitting scripts share: which games are held out, and a little linear algebra.
import { createHash } from 'node:crypto'
import { toID } from '@smogon/calc'

/** `x` holds one row of features per option; several `picked` when only one of them can be told to be it. */
export interface Choice { x: number[][], picked: number | number[] }
const L2 = 1e-4

/** All games between two players land on the same side, so a bo3 series is never split. */
export function heldOut(players: string[]): boolean {
  const pair = players.map(toID).sort().join(' ')
  return createHash('sha1').update(pair).digest().readUInt32BE() % 5 === 0
}

export const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i]!, 0)

/** Inverse of a symmetric positive definite matrix, by Gauss-Jordan elimination. */
export function invert(m: number[][]) {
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

export function probabilities(w: number[], x: number[][]) {
  const scores = x.map(row => dot(w, row))
  const top = Math.max(...scores)
  const odds = scores.map(s => Math.exp(s - top))
  const total = odds.reduce((sum, v) => sum + v, 0)
  return odds.map(v => v / total)
}

/** The choices laid out flat: one row of `x` per option, choice `s` owning rows `start[s]` to `start[s + 1]`. */
function flatten(samples: Choice[]) {
  const size = samples[0]!.x[0]!.length
  const start = new Int32Array(samples.length + 1)
  samples.forEach((s, i) => (start[i + 1] = start[i]! + s.x.length))
  const x = new Float64Array(start[samples.length]! * size)
  let at = 0
  let most = 0
  for (const sample of samples) {
    most = Math.max(most, sample.x.length)
    for (const row of sample.x) {
      x.set(row, at)
      at += size
    }
  }
  return { size, x, start, picked: samples.map(s => [s.picked].flat()), p: new Float64Array(most), q: new Float64Array(most), mean: new Float64Array(size) }
}

/** Adds `sign` times the covariance of the features of these rows, under these odds, to the upper triangle. */
function addCovariance({ size, x, mean }: ReturnType<typeof flatten>, hessian: Float64Array, odds: Float64Array, first: number, rows: number[] | number, sign: number) {
  const count = typeof rows === 'number' ? rows : rows.length
  mean.fill(0)
  for (let o = 0; o < count; o++) {
    const at = (first + (typeof rows === 'number' ? o : rows[o]!)) * size
    for (let i = 0; i < size; i++) {
      const weighted = odds[o]! * x[at + i]!
      // Most features are zero in most options.
      if (weighted === 0) continue
      mean[i]! += weighted
      for (let j = i; j < size; j++) hessian[i * size + j]! += sign * weighted * x[at + j]!
    }
  }
  for (let i = 0; i < size; i++) {
    for (let j = i; j < size; j++) hessian[i * size + j]! -= sign * mean[i]! * mean[j]!
  }
}

/**
 * Adds the gradient, and if asked the Hessian, of the log loss of choices `from` to `to`, and returns
 * that loss. The gradient of one choice is the expected features minus the picked ones.
 */
function pass(data: ReturnType<typeof flatten>, w: number[], from: number, to: number, gradient: Float64Array, hessian?: Float64Array) {
  const { size, x, start, picked, p, q } = data
  let loss = 0
  for (let s = from; s < to; s++) {
    const first = start[s]!
    const count = start[s + 1]! - first
    const among = picked[s]!
    let top = -Infinity
    for (let o = 0; o < count; o++) {
      const at = (first + o) * size
      let score = 0
      for (let i = 0; i < size; i++) score += w[i]! * x[at + i]!
      p[o] = score
      if (score > top) top = score
    }
    let best = -Infinity
    for (let k = 0; k < among.length; k++) best = Math.max(best, p[among[k]!]!)
    let total = 0
    let chosen = 0
    for (let k = 0; k < among.length; k++) chosen += q[k] = Math.exp(p[among[k]!]! - best)
    for (let k = 0; k < among.length; k++) q[k]! /= chosen
    for (let o = 0; o < count; o++) total += p[o] = Math.exp(p[o]! - top)
    loss += top + Math.log(total) - best - Math.log(chosen)
    for (let o = 0; o < count; o++) {
      p[o]! /= total
      const at = (first + o) * size
      for (let i = 0; i < size; i++) gradient[i]! += p[o]! * x[at + i]!
    }
    for (let k = 0; k < among.length; k++) {
      const at = (first + among[k]!) * size
      for (let i = 0; i < size; i++) gradient[i]! -= q[k]! * x[at + i]!
    }
    if (hessian) {
      addCovariance(data, hessian, p, first, count, 1)
      if (among.length > 1) addCovariance(data, hessian, q, first, among, -1)
    }
  }
  return loss
}

/** The mean log loss with its L2 term, its gradient and its Hessian at `w`. */
function objective(data: ReturnType<typeof flatten>, w: number[]) {
  const { size } = data
  const samples = data.picked.length
  const gradient = new Float64Array(size)
  const hessian = new Float64Array(size * size)
  const loss = pass(data, w, 0, samples, gradient, hessian) / samples + L2 / 2 * dot(w, w)
  return {
    loss,
    gradient: Array.from(gradient, (g, i) => g / samples + L2 * w[i]!),
    hessian: square(hessian, size, samples),
  }
}

/** The full mean Hessian, L2 included, from the summed upper triangle. */
const square = (upper: Float64Array, size: number, samples: number) => Array.from({ length: size }, (_, i) =>
  Array.from({ length: size }, (_, j) => upper[Math.min(i, j) * size + Math.max(i, j)]! / samples + (i === j ? L2 : 0)))

/** Solves `m v = b` by Cholesky, with `ridge` added to the diagonal; nothing if not positive definite. */
function solve(m: number[][], b: number[], ridge: number) {
  const low = m.map(row => row.map(() => 0))
  for (let i = 0; i < b.length; i++) {
    for (let j = 0; j <= i; j++) {
      let rest = m[i]![j]! + (i === j ? ridge : 0)
      for (let k = 0; k < j; k++) rest -= low[i]![k]! * low[j]![k]!
      if (i === j && !(rest > 0)) return
      low[i]![j] = i === j ? Math.sqrt(rest) : rest / low[j]![j]!
    }
  }
  const v = [...b]
  for (let i = 0; i < v.length; i++) {
    for (let k = 0; k < i; k++) v[i]! -= low[i]![k]! * v[k]!
    v[i]! /= low[i]![i]!
  }
  for (let i = v.length - 1; i >= 0; i--) {
    for (let k = i + 1; k < v.length; k++) v[i]! -= low[k]![i]! * v[k]!
    v[i]! /= low[i]![i]!
  }
  return v
}

/** Newton's method with a backtracking line search. */
export function fit(samples: Choice[], start = samples[0]!.x[0]!.map(() => 0)) {
  const data = flatten(samples)
  let w = start
  let at = objective(data, w)
  for (let iterations = 0; iterations <= 100; iterations++) {
    if (at.gradient.every(g => Math.abs(g) < 1e-6)) return { w, iterations }
    // With several picked options the loss need not be convex: lean towards gradient descent until it is.
    let ridge = 0
    let step = solve(at.hessian, at.gradient, ridge)
    while (!step) step = solve(at.hessian, at.gradient, ridge = Math.max(10 * ridge, 1e-6))
    const down = dot(at.gradient, step)
    let size = 1
    for (;;) {
      const next = w.map((v, i) => v - size * step[i]!)
      const there = objective(data, next)
      // The slack is for rounding, once the decrease is too small to show in the loss.
      if (there.loss <= at.loss - 1e-4 * size * down + 1e-12) {
        w = next
        at = there
        break
      }
      size /= 2
      if (size < 1e-10) throw new Error('line search found no lower loss')
    }
  }
  throw new Error('Newton did not converge')
}

/** Standard error of each weight, clustered: the choices of a cluster are not independent. */
export function standardErrors(w: number[], clusters: Choice[][]) {
  const data = flatten(clusters.flat())
  const count = data.picked.length
  const upper = new Float64Array(data.size ** 2)
  let from = 0
  const scores = clusters.map((samples) => {
    const score = new Float64Array(data.size)
    pass(data, w, from, from += samples.length, score, upper)
    return Array.from(score, g => g / count)
  })
  return invert(square(upper, data.size, count)).map(row => Math.sqrt(scores.reduce((sum, s) => sum + dot(row, s) ** 2, 0)))
}

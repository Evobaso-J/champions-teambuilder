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

/** The odds of every option, and of the picked ones among themselves: the log loss is that of their sum. */
function odds(w: number[], { x, picked }: Choice) {
  const among = [picked].flat()
  const rows = among.map(o => x[o]!)
  return { p: probabilities(w, x), rows, q: probabilities(w, rows) }
}

function meanRow(p: number[], x: number[][]) {
  const mean = x[0]!.map(() => 0)
  for (let o = 0; o < x.length; o++) {
    for (let i = 0; i < mean.length; i++) mean[i]! += p[o]! * x[o]![i]!
  }
  return mean
}

/** The gradient of one choice's log loss: the expected features minus the picked ones. */
function slope(w: number[], choice: Choice) {
  const { p, rows, q } = odds(w, choice)
  const picked = meanRow(q, rows)
  return meanRow(p, choice.x).map((v, i) => v - picked[i]!)
}

/** Gradient descent with momentum, restarted whenever it points uphill. */
export function fit(samples: Choice[], start = samples[0]!.x[0]!.map(() => 0)) {
  let w = start
  let ahead = w
  let momentum = 1
  // The loss is no more curved than the mean of each choice's largest squared row.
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

/** Standard error of each weight, clustered: the choices of a cluster are not independent. */
export function standardErrors(w: number[], clusters: Choice[][]) {
  const count = clusters.reduce((sum, c) => sum + c.length, 0)
  const hessian = w.map((_, i) => w.map((_, j) => (i === j ? L2 : 0)))
  const addCovariance = (p: number[], x: number[][], sign: number) => {
    const mean = meanRow(p, x)
    for (let o = 0; o < x.length; o++) {
      const off = x[o]!.map((v, i) => v - mean[i]!)
      for (let i = 0; i < w.length; i++) {
        const weighted = sign * p[o]! * off[i]! / count
        for (let j = 0; j < w.length; j++) hessian[i]![j]! += weighted * off[j]!
      }
    }
  }
  const scores = clusters.map((samples) => {
    const score = w.map(() => 0)
    for (const sample of samples) {
      const { p, rows, q } = odds(w, sample)
      addCovariance(p, sample.x, 1)
      if (rows.length > 1) addCovariance(q, rows, -1)
      slope(w, sample).forEach((g, i) => (score[i]! += g / count))
    }
    return score
  })
  return invert(hessian).map(row => Math.sqrt(scores.reduce((sum, s) => sum + dot(row, s) ** 2, 0)))
}

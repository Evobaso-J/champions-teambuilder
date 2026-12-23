// What the fitting scripts share: which games are held out, and a little linear algebra.
import { createHash } from 'node:crypto'
import { toID } from '@smogon/calc'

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

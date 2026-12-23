import { describe, expect, it } from 'vitest'
import { fit } from './fit'

describe('fit', () => {
  it('finds the odds of an option picked three times out of four', () => {
    const x = [[1], [0]]
    const { w: [w] } = fit([0, 0, 0, 1].map(picked => ({ x, picked })))
    expect(w).toBeCloseTo(Math.log(3), 2)
    // Zero gradient, the L2 term included.
    expect(1 / (1 + Math.exp(-w!)) - 0.75 + 1e-4 * w!).toBeCloseTo(0, 6)
  })

  it('counts a choice among several picked options towards their sum', () => {
    const x = [[1], [1], [0]]
    const { w: [w] } = fit([[0, 1], [0, 1], [0, 1], 2].map(picked => ({ x, picked })))
    // Three in four to the first two together: each has 3/8, the last 1/4.
    expect(w).toBeCloseTo(Math.log(1.5), 2)
  })
})

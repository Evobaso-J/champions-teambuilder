import { describe, expect, it } from 'vitest'
import { field, schedule } from './field'

const count = <T>(items: T[]) => [...items.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<T, number>()).values()]

describe('schedule', () => {
  it('gives every opponent the same number of games, from both seats', () => {
    const jobs = schedule(field.length * 10)
    expect(count(jobs.map(j => j.opponent))).toEqual(field.map(() => 10))
    expect(count(jobs.map(j => `${j.opponent}${j.swap}`))).toEqual(Array(field.length * 2).fill(5))
  })

  it('differs by one game at most when the total does not divide', () => {
    const games = count(schedule(field.length * 3 + 4).map(j => j.opponent))
    expect(Math.max(...games) - Math.min(...games)).toBe(1)
  })

  it('is the same every time', () => {
    expect(schedule(30)).toEqual(schedule(30))
  })
})

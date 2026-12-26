import { describe, expect, it } from 'vitest'
import { emptyMember } from './dex'
import { field, fingerprint, playable, schedule, stands } from './field'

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

describe('what can be simulated, and what a saved result is worth', () => {
  const member = (species: string, moves: string[]) => ({ ...emptyMember(species), moves })

  it('needs two Pokémon, each with a move', () => {
    expect(playable([])).toBe(false)
    expect(playable([member('Sneasler', ['Fake Out'])])).toBe(false)
    expect(playable([member('Sneasler', ['Fake Out']), member('Garchomp', [])])).toBe(false)
    expect(playable([member('Sneasler', ['Fake Out']), member('Garchomp', ['Protect'])])).toBe(true)
  })

  it('drops a saved result when the team or the field has changed since', () => {
    const team = [member('Sneasler', ['Fake Out'])]
    const saved = { team: JSON.stringify(team), field: fingerprint() }
    expect(stands(saved, team)).toBe(true)
    expect(stands(saved, [member('Garchomp', ['Protect'])])).toBe(false)
    const changed = field.map((o, i) => (i ? o : { ...o, members: o.members.slice(1) }))
    expect(stands(saved, team, fingerprint(changed))).toBe(false)
    // A result saved before the field was fingerprinted.
    expect(stands({ team: saved.team }, team)).toBe(false)
    expect(stands(null, team)).toBe(false)
  })
})

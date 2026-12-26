import { describe, expect, it } from 'vitest'
import { field } from './field'
import { GAMES, KEPT, TOTAL, candidates, round, top } from './scout'
import { playGame, settings } from './sim'

describe('scout', () => {
  it('tries the 15 lead pairs, then the 6 pairs behind each of the best, then the best again', () => {
    const leads = candidates(0, [])
    expect(leads).toHaveLength(15)
    const first = leads.map((l, i) => ({ ...l, games: 10, wins: i }))
    const second = candidates(1, first)
    expect(second).toHaveLength(KEPT * 6)
    expect(new Set(second.map(a => `${a.lead}`))).toEqual(new Set(top(first).map(a => `${a.lead}`)))
    const last = candidates(2, second.map((a, i) => ({ ...a, games: 10, wins: i })))
    expect(last).toHaveLength(KEPT)
    expect(15 * GAMES[0] + second.length * GAMES[1] + last.length * GAMES[2]).toBe(TOTAL)
  })

  it('gives every candidate its games, each with four different Pokémon and the leads first', () => {
    const tries = candidates(0, [])
    const jobs = round(0, 3, tries, 100)
    expect(jobs).toHaveLength(15 * GAMES[0])
    expect(jobs[0]!.game).toBe(100)
    expect(new Set(jobs.map(j => j.game)).size).toBe(jobs.length)
    for (const [i, job] of jobs.entries()) {
      expect(job.bring!.slice(0, 2)).toEqual(tries[Math.floor(i / GAMES[0])]!.lead)
      expect(new Set(job.bring).size).toBe(4)
    }
    expect(round(0, 3, tries, 100)).toEqual(jobs)
  })

  it('makes the simulator play the four it is told, leads first', () => {
    const team = field[0]!.members
    // Read on the first turn: switching later reorders the side.
    let brought: string[] | undefined
    settings.four = { p1: [5, 2, 0, 3] }
    playGame(team, field[1]!.members, 1, undefined, battle => (brought ??= battle.p1.pokemon.map(p => p.set.species!)))
    settings.four = {}
    expect(brought).toEqual([5, 2, 0, 3].map(i => team[i]!.species))
  })
})

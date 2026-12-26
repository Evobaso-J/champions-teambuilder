import { describe, expect, it } from 'vitest'
import { calibrated, shrunk, calibration, speciesScore } from './calibration'
import type { Calibration } from './calibration'

const model: Calibration = { games: 100, sim: 2, species: 1, alone: 2.5, table: { Strong: 0.05, Weak: -0.05 } }

describe('calibrated', () => {
  it('leaves an even matchup of like teams at 50% and pulls a simulated edge towards it', () => {
    expect(calibrated(0.5, ['Strong'], ['Strong'], model)).toBe(0.5)
    const chance = calibrated(0.7, [], [], model)
    expect(chance).toBeGreaterThan(0.5)
    expect(chance).toBeLessThan(0.7)
  })

  it('gives the two sides chances that add up to one', () => {
    expect(calibrated(0.62, ['Strong', 'Other'], ['Weak'], model) + calibrated(0.38, ['Weak'], ['Strong', 'Other'], model)).toBeCloseTo(1)
  })

  it('rises with the simulated rate and with the species that win in tournaments', () => {
    expect(calibrated(0.6, [], [], model)).toBeGreaterThan(calibrated(0.55, [], [], model))
    expect(calibrated(0.5, ['Strong'], ['Weak'], model)).toBeGreaterThan(0.5)
    expect(calibrated(0.5, ['Weak'], ['Unknown'], model)).toBeLessThan(0.5)
  })

  it('counts a species the table does not hold as average', () => {
    expect(speciesScore(['Strong', 'Unknown'], model.table)).toBe(0.05)
  })
})

describe('shared/calibration.json', () => {
  it('trusts the simulation less than it trusts itself, and never reverses it', () => {
    // A slope of sim / 4 at 50%: under 1 is a pull towards 50%.
    expect(calibration.sim).toBeGreaterThan(0)
    expect(calibration.sim).toBeLessThan(4)
    expect(calibration.species).toBeGreaterThanOrEqual(0)
  })

  it('pulls the simulated rate alone towards 50%, the same from both seats', () => {
    expect(shrunk(0.5, model)).toBe(0.5)
    expect(shrunk(0.7, model)).toBeGreaterThan(0.5)
    expect(shrunk(0.7, model)).toBeLessThan(0.7)
    expect(shrunk(0.7, model) + shrunk(0.3, model)).toBeCloseTo(1)
    // The fitted one: the bot overstates, it does not understate.
    expect(shrunk(0.7)).toBeLessThan(0.7)
  })
})

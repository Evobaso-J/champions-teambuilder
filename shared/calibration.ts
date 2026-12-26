// From a simulated win rate to the chance of winning a real match. The simulation overstates its edge,
// and it does not see what the species on the two teams say by themselves: how teams holding them fared
// in tournaments. `pnpm calibrate` fits both on tournament matches and writes shared/calibration.json.
import calibrationJson from './calibration.json'

/**
 * `table` is, per species, the win rate over 50% of the tournament teams that held it, pulled towards 0
 * where they were few. `sim` and `species` weigh the simulated edge and the gap between the two teams' sums.
 */
export interface Calibration { games: number, sim: number, species: number, table: Record<string, number> }

export const calibration: Calibration = calibrationJson

/** A team's species in the table, summed. A species no tournament team held counts as average. */
export const speciesScore = (species: string[], table: Calibration['table']) => species.reduce((sum, s) => sum + (table[s] ?? 0), 0)

/**
 * The chance that `mine` beats `theirs` in a real match, from the win `rate` the simulation gave it.
 * No constant term: the two sides swapped give one minus it, and equal teams at 50% stay at 50%.
 */
export function calibrated(rate: number, mine: string[], theirs: string[], { sim, species, table }: Calibration = calibration): number {
  const edge = sim * (rate - 0.5) + species * (speciesScore(mine, table) - speciesScore(theirs, table))
  return 1 / (1 + Math.exp(-edge))
}

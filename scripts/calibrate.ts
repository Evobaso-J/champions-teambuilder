// Fits shared/calibration.ts: how the simulated win rate and the species on the two teams turn into the
// chance of winning a real match, on the tournament matches a `pnpm validate --tournaments` run played.
// Every score it prints is out of sample: a match's tournament is left out of the weights and of the
// species table, and the weights are fitted on tables that had not seen their matches either.
// Usage: pnpm calibrate <games per matchup of the run> [run=.replays/validate-tournaments.json] [--save]
// --save fits on every match and writes shared/calibration.json.
import { readFileSync, writeFileSync } from 'node:fs'
import { toID } from '@smogon/calc'
import { calibrated, speciesScore } from '../shared/calibration'
import type { Calibration } from '../shared/calibration'
import { gen } from '../shared/dex'
import { bootstrap, compare } from '../shared/sheets'
import type { Row } from '../shared/sheets'
import { fit } from './fit'

/** A species' win rate is counted as if it had also played this many matches at 50%. 5 to 40 score alike. */
const PRIOR = 10

interface Sheet { player: string, decklist?: { id: string }[] }
interface Tournament { id: string, standings: Sheet[], pairings: { round: number, phase: number, player1: string, player2?: string }[] }
interface Match extends Row { tournament: string, players: [string, string], a: string[], b: string[] }
type Weights = Pick<Calibration, 'sim' | 'species'>

const save = process.argv.includes('--save')
const [gamesArg, runArg] = process.argv.slice(2).filter(a => a !== '--save')
const games = Number(gamesArg)
if (!games) throw new Error('usage: pnpm calibrate <games per matchup of the run> [run.json] [--save]')
const run = new Map((JSON.parse(readFileSync(runArg ?? new URL('../.replays/validate-tournaments.json', import.meta.url), 'utf8')) as Row[]).map(r => [r.id, r]))

// The ids and the species names are those of scripts/validate.ts and of readSheet.
const matches = (JSON.parse(readFileSync(new URL('../.replays/tournaments.json', import.meta.url), 'utf8')) as Tournament[]).flatMap(({ id, standings, pairings }) => {
  const species = new Map(standings.map(s => [s.player, (s.decklist ?? []).map(m => gen.species.get(toID(m.id))?.name ?? m.id)]))
  return pairings.flatMap(({ round, phase, player1, player2 }): Match[] => {
    const row = run.get(`${id}-${phase}-${round}-${player1}-${player2}`)
    return row ? [{ ...row, tournament: id, players: [player1, player2!], a: species.get(player1)!, b: species.get(player2!)! }] : []
  })
})
if (!matches.length) throw new Error('the run and .replays/tournaments.json share no match')
const tournaments = [...new Set(matches.map(m => m.tournament))]

function speciesTable(from: Match[]): Calibration['table'] {
  const seen: Record<string, { won: number, played: number }> = {}
  for (const { a, b, real } of from) {
    for (const [team, won] of [[a, real], [b, 1 - real]] as const) {
      for (const s of team) {
        const entry = (seen[s] ??= { won: 0, played: 0 })
        entry.won += won
        entry.played++
      }
    }
  }
  return Object.fromEntries(Object.entries(seen).map(([s, { won, played }]) => [s, (won + PRIOR / 2) / (played + PRIOR) - 0.5]))
}

/** The species table without these tournaments. */
const tables = new Map<string, Calibration['table']>()
function tableWithout(...left: string[]) {
  const key = left.join(' ')
  if (!tables.has(key)) tables.set(key, speciesTable(matches.filter(m => !left.includes(m.tournament))))
  return tables.get(key)!
}

type Terms = (m: Match, table: Calibration['table']) => [number, number]
const terms: Record<string, Terms> = {
  'simulation, shrunk': m => [m.prediction - 0.5, 0],
  'species alone': (m, table) => [0, speciesScore(m.a, table) - speciesScore(m.b, table)],
  'simulation and species': (m, table) => [m.prediction - 0.5, speciesScore(m.a, table) - speciesScore(m.b, table)],
}

/** The weights of the two terms on these matches; a term that is always 0 keeps a weight of 0. */
function weights(from: Match[], of: Terms, table: (m: Match) => Calibration['table']): Weights {
  const { w } = fit(from.map(m => ({ x: [of(m, table(m)), [0, 0]], picked: 1 - m.real })))
  return { sim: w[0]!, species: w[1]! }
}

/** Each match called by a model that saw nothing of its tournament. */
function heldOut(of: Terms): Row[] {
  return tournaments.flatMap((out) => {
    const w = weights(matches.filter(m => m.tournament !== out), of, m => tableWithout(out, m.tournament))
    const table = tableWithout(out)
    // `calibrated` is its own terms again: a term left out has no weight.
    return matches.filter(m => m.tournament === out).map(m => ({ id: m.id, real: m.real, prediction: calibrated(m.prediction, m.a, m.b, { games, alone: 0, ...w, table }) }))
  })
}

/**
 * What the site shows is one team against several opponents: over the players with at least three matches,
 * the share of their (won, lost) pairs of matches where the won one was given the better chance.
 */
function ordering(rows: Row[]) {
  const chance = new Map(rows.map(r => [r.id, r.prediction]))
  const byPlayer = new Map<string, { won: number, chance: number }[]>()
  for (const m of matches) {
    m.players.forEach((player, seat) => {
      const key = `${m.tournament} ${player}`
      const p = chance.get(m.id)!
      byPlayer.set(key, [...(byPlayer.get(key) ?? []), { won: seat ? 1 - m.real : m.real, chance: seat ? 1 - p : p }])
    })
  }
  return [...byPlayer.values()].filter(played => played.length >= 3).map((played) => {
    let [right, pairs] = [0, 0]
    for (const w of played.filter(x => x.won)) {
      for (const l of played.filter(x => !x.won)) {
        pairs++
        right += w.chance > l.chance ? 1 : w.chance === l.chance ? 0.5 : 0
      }
    }
    return { right, pairs }
  })
}

const signed = (x: number, digits = 3) => `${x > 0 ? '+' : ''}${x.toFixed(digits)}`
const range = (ci: [number, number], digits = 3) => `95% ${signed(ci[0], digits)} to ${signed(ci[1], digits)}`

const raw: Row[] = matches.map(({ id, real, prediction }) => ({ id, real, prediction }))
const rawOrdering = ordering(raw)
console.log(`${matches.length} matches of ${tournaments.length} tournaments, ${games} games each; every model below is scored on tournaments it did not see`)
for (const [name, of] of Object.entries(terms)) {
  const rows = heldOut(of)
  const { a, b, diff } = compare(raw, rows)
  if (name === Object.keys(terms)[0]) console.log(`simulation as played: AUC ${a.auc.toFixed(3)}, Brier ${a.brier.toFixed(4)}`)
  console.log(`${name}: AUC ${b.auc.toFixed(3)}, Brier ${b.brier.toFixed(4)}; against the simulation as played AUC ${signed(diff.auc.value)} (${range(diff.auc.ci)}), Brier ${signed(diff.brier.value, 4)} (${range(diff.brier.ci, 4)})`)
  // Players are resampled, not matches: a player's pairs stand or fall together.
  const pairs = ordering(rows).map((o, i) => ({ o, base: rawOrdering[i]! }))
  const share = (sample: typeof pairs) => {
    const sum = (f: (p: typeof pairs[number]) => number) => sample.reduce((s, p) => s + f(p), 0)
    return [sum(p => p.o.right) / sum(p => p.o.pairs), (sum(p => p.o.right) - sum(p => p.base.right)) / sum(p => p.o.pairs)]
  }
  const [value, change] = share(pairs)
  const [, changeCi] = bootstrap(pairs, share)
  console.log(`  one player's matches in the right order: ${value!.toFixed(3)}, ${signed(change!)} against the simulation (${range(changeCi!)})`)
}

if (save) {
  const table = speciesTable(matches)
  const round = (x: number) => Math.round(x * 1000) / 1000
  // As out of sample as the weights can be: each match's table had not seen its tournament.
  const w = weights(matches, terms['simulation and species']!, m => tableWithout(m.tournament))
  const alone = weights(matches, terms['simulation, shrunk']!, () => table).sim
  const model: Calibration = { games, sim: round(w.sim), species: round(w.species), alone: round(alone), table: Object.fromEntries(Object.entries(table).map(([s, v]) => [s, round(v)])) }
  writeFileSync(new URL('../shared/calibration.json', import.meta.url), JSON.stringify(model) + '\n')
  console.log(`wrote shared/calibration.json: simulation ${model.sim} (alone ${model.alone}), species ${model.species}, ${Object.keys(table).length} species`)
}

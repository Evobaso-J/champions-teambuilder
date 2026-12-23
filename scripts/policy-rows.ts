// The part of scripts/policy.ts that reads the replays into one row of features per option of every
// decision. It is the slow part, so its result is cached: see scripts/cache.ts.
import { existsSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { features, habitKey, readDecisions, switchFeatures } from '../shared/policy'
import type { Decision, Habits } from '../shared/policy'
import { groupSeries, histories, seriesFeatures } from '../shared/series'
import type { History, Replay } from '../shared/series'
import type { Spread } from '../shared/sheets'
import { heldOut } from './fit'
import { parallel, serve } from './workers'

/** What the reports need to know of an option. */
export interface RowOption { move: string, target?: { slot: string }, switchTo?: boolean }
/** One decision: `x` holds one row of features per option, `turn` is shared by the two of a side's turn. */
export interface Row { x: number[][], picked: number, options: RowOption[], firstTurn: boolean, turn: number, series?: string, number?: number }
/** A rate over fewer chances than this is noise, as in scripts/replay-stats.mjs. */
const MIN_CHANCES = 15
/** Games a worker takes at a time. */
const CHUNK = 50

// Written by `pnpm spreads`.
export const spreadsFile = new URL('../.replays/spreads.json', import.meta.url)
const readSpreads = (): Record<string, Spread> => (existsSync(spreadsFile) ? JSON.parse(readFileSync(spreadsFile, 'utf8')) : {})

/** How often each move was picked when it was there to pick, by species and overall. */
function habitRates(decisions: Decision[]): Habits {
  const chances: Record<string, number> = {}
  const picks: Record<string, number> = {}
  for (const { actor, options, picked } of decisions) {
    for (const move of actor.moves.filter(m => !actor.barred.includes(m))) {
      for (const species of [actor.base, '']) {
        const key = habitKey(species, move, actor.firstTurn)
        chances[key] = (chances[key] ?? 0) + 1
        picks[key] = (picks[key] ?? 0) + Number(options[picked]!.move === move)
      }
    }
  }
  return Object.fromEntries(Object.entries(chances).filter(([, n]) => n >= MIN_CHANCES).map(([key, n]) => [key, picks[key]! / n]))
}

/** How often each species switched out of its turns on the field, and all of them under ''. */
function switchRates(fielded: string[], decisions: Decision[]): Record<string, number> {
  const chances: Record<string, number> = {}
  const picks: Record<string, number> = {}
  for (const species of fielded) {
    for (const key of [species, '']) chances[key] = (chances[key] ?? 0) + 1
  }
  for (const { actor, options, picked } of decisions) {
    if (!options[picked]!.switchTo) continue
    for (const key of [actor.base, '']) picks[key] = (picks[key] ?? 0) + 1
  }
  return Object.fromEntries(Object.entries(chances).filter(([, n]) => n >= MIN_CHANCES).map(([key, n]) => [key, (picks[key] ?? 0) / n]))
}

interface Job { games: { log: string[], history?: History }[], switching: boolean, habits: Habits, switchHabits?: Record<string, number> }

/** The rows of each game, and the names of their features. */
function rowsOf({ games, switching, habits, switchHabits }: Job) {
  const spreads = readSpreads()
  let names: string[] = []
  const rows = games.map(({ log, history }) => {
    const turns = new Map<Decision['position'], number>()
    return readDecisions(log, spreads, switching)!.decisions.map((decision): Row => {
      const { position, actor, seat, options, picked } = decision
      // A switch option has every move and series feature at 0.
      const moves = options.map(o => (o.switchTo
        ? undefined
        : { ...features(position, actor, o, habits), ...history && seriesFeatures(history, seat, position, actor, o) }))
      const zero = Object.fromEntries(Object.keys(moves[0]!).map(k => [k, 0]))
      const named = options.map((o, i) => ({ ...(moves[i] ?? zero), ...switchHabits && switchFeatures(position, actor, o, switchHabits) }))
      names = Object.keys(named[0]!)
      if (!turns.has(position)) turns.set(position, turns.size)
      return {
        x: named.map(r => Object.values(r)),
        picked,
        options: options.map(o => ({ move: o.move, target: o.target && { slot: o.target.slot }, switchTo: !!o.switchTo })),
        firstTurn: actor.firstTurn,
        turn: turns.get(position)!,
        series: history?.series,
        number: history?.number,
      }
    })
  })
  return { rows, names }
}

/** With `series` each decision also knows the earlier games, with `switching` switching out is among its options. */
export async function readRows(replays: Replay[], series: boolean, switching: boolean) {
  const spreads = readSpreads()
  const { placed, unplaced } = groupSeries(series ? replays : [])
  // A game that could not be placed reads as a first game, so its features are all 0.
  const past = histories([...placed, ...unplaced.map(replay => ({ series: replay.id, number: 1, replay }))])

  const skipped: Record<string, number> = {}
  const switches: Record<string, number> = {}
  const add = (to: Record<string, number>, from: Record<string, number>) => {
    for (const [reason, n] of Object.entries(from)) to[reason] = (to[reason] ?? 0) + n
  }
  let unreadable = 0
  const games = replays.flatMap(({ id, players, log }) => {
    const game = readDecisions(log, spreads, switching)
    if (!game) {
      unreadable++
      return []
    }
    add(skipped, game.skipped)
    add(switches, game.switches)
    return [{ log, test: heldOut(players), history: past.get(id), decisions: game.decisions, fielded: game.fielded }]
  })
  const training = games.filter(g => !g.test)
  // Move pick rates are over the turns it moved, as without switches.
  const habits = habitRates(training.flatMap(g => g.decisions.filter(d => !d.options[d.picked]!.switchTo)))
  const switchHabits = switching ? switchRates(training.flatMap(g => g.fielded), training.flatMap(g => g.decisions)) : undefined

  const jobs: Job[] = []
  for (let from = 0; from < games.length; from += CHUNK) {
    jobs.push({ games: games.slice(from, from + CHUNK).map(({ log, history }) => ({ log, history })), switching, habits, switchHabits })
  }
  const done = await parallel<Job, ReturnType<typeof rowsOf>>(fileURLToPath(import.meta.url), [], jobs, availableParallelism())
  const rows = done.flatMap(d => d.rows)

  let seriesInfo: { added: string[], lines: string[] } | undefined
  if (series) {
    const numbers = placed.map(p => p.number)
    const cached = [...past.values()]
    const first = training.flatMap(g => g.decisions)[0]!
    seriesInfo = {
      added: Object.keys(seriesFeatures(cached[0]!, 'p1', first.position, first.actor, first.options[0]!)),
      lines: [
        `series: ${new Set(placed.map(p => p.series)).size}, games 1 / 2 / 3: ${[1, 2, 3].map(n => numbers.filter(v => v === n).length).join(' / ')}, logs not placed: ${unplaced.length}`,
        `games 2 and 3 with an earlier game not cached: ${cached.filter(h => h.earlier.length < h.number - 1).length} of ${cached.filter(h => h.number > 1).length}`,
      ],
    }
  }
  return {
    unreadable,
    skipped,
    switches,
    habits,
    switchHabits,
    seriesInfo,
    names: done.at(-1)!.names,
    games: games.map((g, i) => ({ test: g.test, rows: rows[i]! })),
  }
}

if (process.argv[2] === '--child') serve(rowsOf)

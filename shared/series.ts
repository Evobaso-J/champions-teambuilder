// Best-of-three series: which cached games belong together, what happened in the earlier ones, and
// what that says about an option. All features are 0 in game 1.
import { toID } from '@smogon/calc'
import type { Active, Option, Position } from './policy'
import { walk } from './positions'
import type { Seat } from './positions'
import { SINGLE_TARGET, dex } from './showdown'

export interface Replay { id: string, players: string[], uploadtime: number, log: string[] }
export interface Placed<R extends Replay = Replay> { series: string, number: number, replay: R }

/** Showdown heads each game of a series with its number and the room of the series. */
const HEADING = /^\|uhtml\|bestof\|.*Game (\d+)<\/strong> of <a href="\/(game-bestof\d-[^"]+)"/
/** Without a heading, games further apart than this are two series. */
const GAP_SECONDS = 30 * 60

const winnerOf = (log: string[]) => toID(log.find(l => l.startsWith('|win|'))?.slice(5) ?? '')

/** Each player with their sheet; undefined without both. */
function matchup(log: string[]) {
  const sides = (['p1', 'p2'] as const).map((seat) => {
    const name = log.find(l => l.startsWith(`|player|${seat}|`))?.split('|')[3]
    const sheet = log.find(l => l.startsWith(`|showteam|${seat}|`))?.split('|').slice(3).join('|')
    return name && sheet ? `${toID(name)} ${sheet}` : undefined
  })
  return sides.every(Boolean) ? sides.sort().join('\n') : undefined
}

/**
 * Places each game in its series: by the heading of its log, else with the games of the same players
 * and sheets that follow each other closely, until someone has two wins. `unplaced` have neither.
 */
export function groupSeries<R extends Replay>(replays: R[]) {
  const placed: Placed<R>[] = []
  const unplaced: R[] = []
  const open = new Map<string, { series: string, games: R[] }>()
  for (const replay of [...replays].sort((a, b) => a.uploadtime - b.uploadtime)) {
    let heading: RegExpMatchArray | null = null
    for (const line of replay.log) {
      if ((heading = line.match(HEADING)) || line.startsWith('|turn|')) break
    }
    if (heading) {
      placed.push({ series: heading[2]!, number: Number(heading[1]), replay })
      continue
    }
    const key = matchup(replay.log)
    if (!key) {
      unplaced.push(replay)
      continue
    }
    let run = open.get(key)
    const wins = run?.games.map(g => winnerOf(g.log)) ?? []
    const over = wins.some(w => w && wins.filter(v => v === w).length === 2)
    if (!run || over || run.games.length === 3 || replay.uploadtime - run.games.at(-1)!.uploadtime > GAP_SECONDS) {
      open.set(key, run = { series: replay.id, games: [] })
    }
    run.games.push(replay)
    placed.push({ series: run.series, number: run.games.length, replay })
  }
  return { placed, unplaced }
}

/** A move picked on a first turn out; `target` is the foe a single-target move was aimed at. */
export interface Pick { species: string, move: string, target?: string }
/** What one side showed in a game. Species are base species, moves are ids. */
export interface Shown {
  brought: string[]
  leads: string[]
  first: Pick[]
  uses: Record<string, Record<string, number>>
  megaTurn?: number
  won: boolean
}
/** One game, by player id. */
export type Summary = Record<string, Shown>

const baseSpecies = (name: string) => dex.species.get(name).baseSpecies

export function readGame(log: string[]): { players: Record<Seat, string>, shown: Summary } {
  const players: Record<Seat, string> = { p1: '', p2: '' }
  const shown: Record<Seat, Shown> = {
    p1: { brought: [], leads: [], first: [], uses: {}, won: false },
    p2: { brought: [], leads: [], first: [], uses: {}, won: false },
  }
  // Keyed by "p1:Nick".
  const species = new Map<string, string>()
  const acted = new Set<string>()
  const who = (ident: string) => ({ seat: ident.slice(0, 2) as Seat, key: `${ident.slice(0, 2)}:${ident.slice(ident.indexOf(': ') + 2)}` })
  let turn = 0
  const winner = walk(log, ([, cmd, a = '', b = '', c = '', ...rest]) => {
    const { seat, key } = who(a)
    if (cmd === 'player' && b) {
      players[a as Seat] = toID(b)
    }
    else if (cmd === 'turn') {
      turn = Number(a)
    }
    else if (cmd === 'switch' || cmd === 'drag') {
      const name = baseSpecies(b.split(',')[0]!)
      species.set(key, name)
      acted.delete(key)
      if (!shown[seat].brought.includes(name)) shown[seat].brought.push(name)
      if (!turn) shown[seat].leads.push(name)
    }
    else if (cmd === '-mega') {
      shown[seat].megaTurn = turn
    }
    else if (cmd === 'cant') {
      acted.add(key)
    }
    else if (cmd === 'move' && ![c, ...rest].some(p => p.startsWith('[from]'))) {
      const name = species.get(key)!
      const move = toID(b)
      const uses = (shown[seat].uses[name] ??= {})
      uses[move] = (uses[move] ?? 0) + 1
      if (acted.has(key)) return
      acted.add(key)
      const at = c && SINGLE_TARGET.includes(dex.moves.get(move).target) ? who(c) : undefined
      shown[seat].first.push({ species: name, move, target: at && at.seat !== seat ? species.get(at.key) : undefined })
    }
  })
  if (winner) shown[winner].won = true
  return { players, shown: { [players.p1]: shown.p1, [players.p2]: shown.p2 } }
}

/** What a player knows going into a game: its number and the earlier games of the series, in order. */
export interface History { series: string, number: number, players: Record<Seat, string>, earlier: { number: number, shown: Summary }[] }

/** The history of each placed game, by replay id. An earlier game that is not cached is missing from it. */
export function histories(placed: Placed[]): Map<string, History> {
  const games = placed.map(p => ({ ...p, ...readGame(p.replay.log) })).sort((a, b) => a.number - b.number)
  const series = Map.groupBy(games, g => g.series)
  return new Map(games.map(g => [g.replay.id, {
    series: g.series,
    number: g.number,
    players: g.players,
    earlier: series.get(g.series)!.filter(e => e.number < g.number).map(({ number, shown }) => ({ number, shown })),
  }]))
}

export function seriesFeatures(history: History, seat: Seat, position: Position, actor: Active, { move: name, target }: Option) {
  const move = dex.moves.get(name)
  const stall = !!move.stallingMove
  const me = history.players[seat]
  const them = history.players[seat === 'p1' ? 'p2' : 'p1']
  const species = baseSpecies(actor.base)
  const previous = history.earlier.find(g => g.number === history.number - 1)?.shown
  const [mine, theirs] = [previous?.[me], previous?.[them]]
  const picked = (side: Shown | undefined, mon: Active, test: (p: Pick) => boolean) =>
    !!side?.first.some(p => p.species === baseSpecies(mon.base) && test(p))

  const repeat = actor.firstTurn && picked(mine, actor, p => p.move === move.id)
  let uses = 0
  let total = 0
  for (const { shown } of history.earlier) {
    for (const [id, n] of Object.entries(shown[me]?.uses[species] ?? {})) {
      total += n
      if (id === move.id) uses += n
    }
  }
  return {
    repeatFirst: Number(repeat),
    repeatFirstLost: Number(repeat && !!theirs?.won),
    usedBefore: total ? uses / total : 0,
    foeProtectedFirst: Number(move.category !== 'Status' && !!target?.firstTurn
      && picked(theirs, target, p => !!dex.moves.get(p.move).stallingMove)),
    foeFakedOutFirst: Number(stall && position.foe.active.some(f => f.firstTurn && picked(theirs, f, p => p.move === 'fakeout'))),
    foeHitMeFirst: Number(stall && actor.firstTurn && !!theirs?.first.some(p => p.target === species)),
    game3: Number(stall && history.number === 3),
  }
}

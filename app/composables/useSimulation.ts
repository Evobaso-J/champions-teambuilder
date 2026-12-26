import { WATCHED, field, fingerprint, schedule, stands } from '~~/shared/field'
import type { Job } from '~~/shared/field'
import { addGame, pattern, watchable } from '~~/shared/reasons'
import type { Pattern } from '~~/shared/reasons'
import { GAMES, TOTAL, candidates, round, top } from '~~/shared/scout'
import type { Tried } from '~~/shared/scout'
import type { Member } from '~~/shared/dex'
import workerUrl from '../workers/sim.worker.ts?worker&url'

interface Simulation {
  running: boolean
  total: number
  games: number
  wins: number
  /** Games, wins (a tie is half a win) and ties against each team of the field, in the field's order, with what the lost and the won ones have in common. `best` and `replays`: what going deeper into that opponent found, the arrangements that win most (shared/scout.ts) and the games the first of them played best. */
  opponents: { games: number, wins: number, ties?: number, replays: Replay[], why: Pattern, best?: Tried[] }[]
  /** A search for the best four against one opponent is on: how far it is. */
  scouting?: { opponent: number, games: number, total: number }
  /** How many background threads are playing. */
  threads?: number
  /** This browser refused to start background threads, so no game was played. */
  blocked?: boolean
}

/** `errors`: choices in the game that a person would not make. `waste`: the HP bars its choices left on the table, see `judged` in shared/sim.ts. */
export interface Replay { game: number, won: boolean, tied?: boolean, seat: 'p1' | 'p2', errors: number, waste: number, log: string[] }
/** The games of a run: it starts by itself, so there is one size, the one whose margin is about ±2 points. */
export const RUN_GAMES = 4000
/** Games run on this many threads at most: more starves the page on big machines and gains little. */
const MAX_WORKERS = 8

const empty = (): Simulation => ({ running: false, total: 0, games: 0, wins: 0, opponents: field.map(() => ({ games: 0, wins: 0, ties: 0, replays: [], why: pattern() })) })
let run = 0
let pool: Worker[] = []

// v3: games are kept with their errors, opponents with their pattern and its leads.
const KEY = 'simulation-v3'

/** The last finished simulation, if it was played with this very team against today's field: the field is refreshed daily. */
function load(team: Member[]): Simulation {
  try {
    for (const old of ['simulation-v1', 'simulation-v2']) localStorage.removeItem(old)
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (stands(saved, team) && saved.state?.opponents?.length === field.length) {
      for (const o of saved.state.opponents) o.replays = o.replays.map(markRaw)
      return { ...saved.state, running: false, scouting: undefined }
    }
  }
  catch { /* nothing usable saved: start empty */ }
  return empty()
}

/** Keeps a finished simulation for the next visit, next to the team it belongs to. */
function save(team: Member[], state: Simulation) {
  const write = (kept: Simulation) => localStorage.setItem(KEY, JSON.stringify({ team: JSON.stringify(team), field: fingerprint(), state: kept }))
  try {
    write(state)
  }
  catch {
    // Replays are most of the size: when the browser's storage is full, the numbers alone are kept.
    try {
      write({ ...state, opponents: state.opponents.map(o => ({ ...o, replays: [] })) })
    }
    catch { /* storage unavailable: the result lasts for this visit only */ }
  }
}

/** What a thread sends back for one game. */
interface Played { job: Job, result: number, brought: string[], foeLead: string[], falls: string[], log?: string[], errors?: number, waste?: number }

function stop() {
  for (const worker of pool) worker.terminate()
  pool = []
}

/** Simulated games of the current team against the field, played in this browser. */
export function useSimulation() {
  const team = useTeam()
  const state = useState<Simulation>('simulation', () => load(team.value))

  function reset() {
    run++
    stop()
    state.value = empty()
    try {
      localStorage.removeItem(KEY)
    }
    catch { /* see save */ }
  }

  /**
   * Plays `jobs` on background threads and hands each game to `record` once, while `mine` is still the latest run.
   * False when this browser starts no thread. Games never run on the page's own thread: one game would freeze it for seconds.
   */
  async function play(jobs: Job[], members: Member[], mine: number, record: (played: Played) => void) {
    const played = new Set<number>()
    // One thread per core, leaving one for the page.
    const size = Math.max(1, Math.min(MAX_WORKERS, (navigator.hardwareConcurrency || 2) - 1, jobs.length))
    let next = 0
    const again: Job[] = []

    const playOn = (source: string) => new Promise<boolean>((resolve) => {
      try {
        pool = Array.from({ length: size }, () => new Worker(source, { type: 'module' }))
      }
      catch {
        return resolve(false)
      }
      state.value.threads = pool.length
      for (const worker of pool) {
        let doing: Job | undefined
        const feed = () => {
          doing = again.pop() ?? jobs[next++]
          if (doing) worker.postMessage({ job: doing, team: members })
        }
        worker.onmessage = ({ data }: MessageEvent<Played>) => {
          if (mine === run && !played.has(data.job.game)) {
            played.add(data.job.game)
            record(data)
          }
          if (mine !== run || played.size === jobs.length) resolve(true)
          else feed()
        }
        // A thread that cannot load or crashes hands its game to the others.
        worker.onerror = () => {
          worker.terminate()
          pool = pool.filter(w => w !== worker)
          if (doing) again.push(doing)
          if (!pool.length) resolve(false)
        }
        feed()
      }
    })

    let done = await playOn(workerUrl)
    // Some embedded pages refuse a thread loaded by address: there it starts from a copy of the same file.
    if (!done && mine === run && !played.size) {
      next = 0
      again.length = 0
      try {
        const copy = URL.createObjectURL(await (await fetch(workerUrl)).blob())
        // A newer run may have started while the file was read: the threads are its own now.
        if (mine === run) done = await playOn(copy)
        URL.revokeObjectURL(copy)
      }
      catch { /* the file cannot be read either */ }
    }
    stop()
    return done
  }

  async function start(total = RUN_GAMES) {
    const mine = ++run
    stop()
    state.value = { ...empty(), running: true, total }
    const members: Member[] = JSON.parse(JSON.stringify(team.value))
    // The whole schedule is drawn up front, so the result does not depend on the order the threads finish in.
    const done = await play(schedule(total), members, mine, ({ job, result, brought, foeLead, falls }) => {
      const s = state.value
      const o = s.opponents[job.opponent]!
      s.games++
      s.wins += result
      o.games++
      o.wins += result
      if (result === 0.5) o.ties = (o.ties ?? 0) + 1
      addGame(o.why, result, brought, foeLead, falls)
    })
    if (mine !== run) return
    if (!done) {
      state.value = { ...empty(), blocked: true }
      return
    }
    state.value.running = false
    save(members, state.value)
  }

  /**
   * Goes deeper into one opponent: searches the four to bring, round by round, and keeps the best arrangements
   * with it. The last round is judged as it is played, and the games the winner played best are kept to watch.
   */
  async function scout(opponent: number) {
    const mine = ++run
    stop()
    const members: Member[] = JSON.parse(JSON.stringify(team.value))
    state.value.scouting = { opponent, games: 0, total: TOTAL }
    let found: Tried[] = []
    let kept: Replay[][] = []
    let from = 0
    for (let n = 0; n < GAMES.length; n++) {
      // Every round counts afresh, so the last one's rates owe nothing to the luck that picked its candidates.
      found = candidates(n, found).map(c => ({ ...c, games: 0, wins: 0 }))
      const first = from
      const last = n === GAMES.length - 1
      kept = found.map(() => [])
      const jobs = round(n, opponent, found, first).map(job => ({ ...job, judge: last }))
      from += jobs.length
      const done = await play(jobs, members, mine, ({ job, result, log, errors, waste }) => {
        const c = Math.floor((job.game - first) / GAMES[n]!)
        const tried = found[c]!
        tried.games++
        tried.wins += result
        state.value.scouting!.games++
        if (!log) return
        // markRaw: a log is hundreds of lines nobody edits, so it stays out of Vue's change tracking.
        kept[c]!.push(markRaw({ game: job.game, won: result === 1, tied: result === 0.5, seat: job.swap ? 'p2' : 'p1', errors: errors!, waste: waste!, log }))
        // Twice what is shown: enough lost and enough won ones stay for whichever half ends up short.
        kept[c] = watchable(kept[c]!, 2 * WATCHED)
      })
      if (mine !== run) return
      if (!done) {
        state.value.scouting = undefined
        state.value.blocked = true
        return
      }
    }
    const best = top(found)
    Object.assign(state.value.opponents[opponent]!, { best, replays: watchable(kept[found.indexOf(best[0]!)]!, WATCHED) })
    state.value.scouting = undefined
    save(members, state.value)
  }

  /** Stops a search and keeps the simulation it belongs to. */
  function stopScout() {
    run++
    stop()
    state.value.scouting = undefined
  }

  return { state, start, reset, scout, stopScout }
}

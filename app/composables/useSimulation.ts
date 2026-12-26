import { WATCHED, field, schedule } from '~~/shared/field'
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
  /** Games, wins (a tie is half a win) and ties against each team of the field, in the field's order, with the games kept to watch and what the lost and the won ones have in common. `best`: the arrangements a search found to win most, see shared/scout.ts. */
  opponents: { games: number, wins: number, ties?: number, replays: Replay[], why: Pattern, best?: Tried[], judged?: boolean }[]
  /** A search for the best four against one opponent is on: how far it is. */
  scouting?: { opponent: number, games: number, total: number }
  /** The games kept against one opponent are being played again to count their weak plays. */
  judging?: { opponent: number, games: number, total: number }
  /** How many background threads are playing. */
  threads?: number
  /** This browser refused to start background threads, so no game was played. */
  blocked?: boolean
}

/** `errors`: choices in the game that a person would not make. `waste`: the HP bars its choices left on the table, see `judged` in shared/sim.ts, once it has been judged. */
export interface Replay { game: number, won: boolean, tied?: boolean, seat: 'p1' | 'p2', errors: number, waste?: number, log: string[] }
/** Games run on this many threads at most: more starves the page on big machines and gains little. */
const MAX_WORKERS = 8

const empty = (): Simulation => ({ running: false, total: 0, games: 0, wins: 0, opponents: field.map(() => ({ games: 0, wins: 0, ties: 0, replays: [], why: pattern() })) })
let run = 0
let pool: Worker[] = []

// v3: games are kept with their errors, opponents with their pattern and its leads.
const KEY = 'simulation-v3'

/** The last finished simulation, if it was played with this very team against today's field. */
function load(team: Member[]): Simulation {
  try {
    for (const old of ['simulation-v1', 'simulation-v2']) localStorage.removeItem(old)
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved?.team === JSON.stringify(team) && saved.state?.opponents?.length === field.length) {
      for (const o of saved.state.opponents) o.replays = o.replays.map(markRaw)
      return { ...saved.state, running: false, scouting: undefined, judging: undefined }
    }
  }
  catch { /* nothing usable saved: start empty */ }
  return empty()
}

/** Keeps a finished simulation for the next visit, next to the team it belongs to. */
function save(team: Member[], state: Simulation) {
  const write = (kept: Simulation) => localStorage.setItem(KEY, JSON.stringify({ team: JSON.stringify(team), state: kept }))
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
interface Played { job: Job, result: number, log: string[], errors: number, brought: string[], foeLead: string[], falls: string[], waste?: number }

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
        done = await playOn(copy)
        URL.revokeObjectURL(copy)
      }
      catch { /* the file cannot be read either */ }
    }
    stop()
    return done
  }

  async function start(total: number) {
    const mine = ++run
    stop()
    state.value = { ...empty(), running: true, total }
    const members: Member[] = JSON.parse(JSON.stringify(team.value))
    // The whole schedule is drawn up front, so the result does not depend on the order the threads finish in.
    const done = await play(schedule(total), members, mine, ({ job, result, log, errors, brought, foeLead, falls }) => {
      const s = state.value
      const o = s.opponents[job.opponent]!
      s.games++
      s.wins += result
      o.games++
      o.wins += result
      if (result === 0.5) o.ties = (o.ties ?? 0) + 1
      addGame(o.why, result, brought, foeLead, falls)
      // markRaw: a log is hundreds of lines nobody edits, so it stays out of Vue's change tracking.
      o.replays.push(markRaw({ game: job.game, won: result === 1, tied: result === 0.5, seat: job.swap ? 'p2' : 'p1', errors, log }))
      // Twice what is shown: enough lost and enough won ones stay for whichever half ends up short.
      o.replays = watchable(o.replays, 2 * WATCHED)
    })
    if (mine !== run) return
    if (!done) {
      state.value = { ...empty(), blocked: true }
      return
    }
    for (const o of state.value.opponents) o.replays = watchable(o.replays, WATCHED)
    state.value.running = false
    save(members, state.value)
  }

  /** Searches the four to bring against one opponent, round by round, and keeps the best arrangements with it. */
  async function scout(opponent: number) {
    const mine = ++run
    stop()
    const members: Member[] = JSON.parse(JSON.stringify(team.value))
    state.value.judging = undefined
    state.value.scouting = { opponent, games: 0, total: TOTAL }
    let found: Tried[] = []
    let from = 0
    for (let n = 0; n < GAMES.length; n++) {
      // Every round counts afresh, so the last one's rates owe nothing to the luck that picked its candidates.
      found = candidates(n, found).map(c => ({ ...c, games: 0, wins: 0 }))
      const first = from
      const jobs = round(n, opponent, found, first)
      from += jobs.length
      const done = await play(jobs, members, mine, ({ job, result }) => {
        const tried = found[Math.floor((job.game - first) / GAMES[n]!)]!
        tried.games++
        tried.wins += result
        state.value.scouting!.games++
      })
      if (mine !== run) return
      if (!done) {
        state.value.scouting = undefined
        state.value.blocked = true
        return
      }
    }
    state.value.opponents[opponent]!.best = top(found)
    state.value.scouting = undefined
    save(members, state.value)
  }

  /** Stops a search and keeps the simulation it belongs to. */
  function stopScout() {
    run++
    stop()
    state.value.scouting = undefined
  }

  /**
   * Plays every game against one opponent again, counting its weak plays, and keeps the ones played best of all.
   * It waits its turn: a run or a search in progress is not interrupted for it.
   */
  async function judge(opponent: number) {
    const s = state.value
    const o = s.opponents[opponent]
    if (!o || o.judged || !o.games || s.running || s.scouting || s.judging) return
    const mine = ++run
    const members: Member[] = JSON.parse(JSON.stringify(team.value))
    // The same seeds give the same games: only the judgement is new.
    const jobs = schedule(s.total).filter(job => job.opponent === opponent).map(job => ({ ...job, judge: true }))
    s.judging = { opponent, games: 0, total: jobs.length }
    let best: Replay[] = []
    const done = await play(jobs, members, mine, ({ job, result, log, errors, waste }) => {
      best.push(markRaw({ game: job.game, won: result === 1, tied: result === 0.5, seat: job.swap ? 'p2' : 'p1', errors, waste, log }))
      best = watchable(best, 2 * WATCHED)
      state.value.judging!.games++
    })
    if (mine !== run) return
    state.value.judging = undefined
    if (!done) return
    o.replays = watchable(best, WATCHED)
    o.judged = true
    save(members, state.value)
  }

  return { state, start, reset, scout, stopScout, judge }
}

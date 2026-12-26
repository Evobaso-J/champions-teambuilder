import { WATCHED, field, schedule } from '~~/shared/field'
import type { Job } from '~~/shared/field'
import { addGame, pattern, watchable } from '~~/shared/reasons'
import type { Pattern } from '~~/shared/reasons'
import type { Member } from '~~/shared/dex'
import workerUrl from '../workers/sim.worker.ts?worker&url'

interface Simulation {
  running: boolean
  total: number
  games: number
  wins: number
  /** Games, wins (a tie is half a win) and ties against each team of the field, in the field's order, with the games kept to watch and what the lost and the won ones have in common. */
  opponents: { games: number, wins: number, ties?: number, replays: Replay[], why: Pattern }[]
  /** How many background threads are playing. */
  threads?: number
  /** This browser refused to start background threads, so no game was played. */
  blocked?: boolean
}

/** `errors`: choices in the game that a person would not make. */
export interface Replay { game: number, won: boolean, tied?: boolean, seat: 'p1' | 'p2', errors: number, log: string[] }
/** Games run on this many threads at most: more starves the page on big machines and gains little. */
const MAX_WORKERS = 8

const empty = (): Simulation => ({ running: false, total: 0, games: 0, wins: 0, opponents: field.map(() => ({ games: 0, wins: 0, ties: 0, replays: [], why: pattern() })) })
let run = 0
let pool: Worker[] = []

// v2: games are kept with their errors, opponents with their pattern.
const KEY = 'simulation-v2'

/** The last finished simulation, if it was played with this very team against today's field. */
function load(team: Member[]): Simulation {
  try {
    localStorage.removeItem('simulation-v1')
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (saved?.team === JSON.stringify(team) && saved.state?.opponents?.length === field.length) {
      for (const o of saved.state.opponents) o.replays = o.replays.map(markRaw)
      return { ...saved.state, running: false }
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

/** Simulated games of the current team against the field, played in this browser. */
export function useSimulation() {
  const team = useTeam()
  const state = useState<Simulation>('simulation', () => load(team.value))

  function stop() {
    for (const worker of pool) worker.terminate()
    pool = []
  }

  function reset() {
    run++
    stop()
    state.value = empty()
    try {
      localStorage.removeItem(KEY)
    }
    catch { /* see save */ }
  }

  async function start(total: number) {
    const mine = ++run
    stop()
    state.value = { ...empty(), running: true, total }
    const members: Member[] = JSON.parse(JSON.stringify(team.value))
    // The whole schedule is drawn up front, so the result does not depend on the order the threads finish in.
    const jobs = schedule(total)
    const played = new Set<number>()

    function record(job: Job, result: number, log: string[], errors: number, brought: string[], falls: string[]) {
      if (mine !== run || played.has(job.game)) return
      played.add(job.game)
      const s = state.value
      const o = s.opponents[job.opponent]!
      s.games++
      s.wins += result
      o.games++
      o.wins += result
      if (result === 0.5) o.ties = (o.ties ?? 0) + 1
      addGame(o.why, result, brought, falls)
      // markRaw: a log is hundreds of lines nobody edits, so it stays out of Vue's change tracking.
      o.replays.push(markRaw({ game: job.game, won: result === 1, tied: result === 0.5, seat: job.swap ? 'p2' : 'p1', errors, log }))
      // Twice what is shown: enough lost and enough won ones stay for whichever half ends up short.
      o.replays = watchable(o.replays, 2 * WATCHED)
    }

    // One thread per core, leaving one for the page.
    const size = Math.max(1, Math.min(MAX_WORKERS, (navigator.hardwareConcurrency || 2) - 1, total))
    let next = 0
    const again: Job[] = []

    /** Plays what is left on threads started from `source`. Games never run on the page's own thread: one game would freeze it for seconds. */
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
        worker.onmessage = ({ data }: MessageEvent<{ job: Job, result: number, log: string[], errors: number, brought: string[], falls: string[] }>) => {
          record(data.job, data.result, data.log, data.errors, data.brought, data.falls)
          if (mine !== run || played.size === total) resolve(true)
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
    if (mine !== run) return
    if (!done) {
      state.value = { ...empty(), blocked: true }
      return
    }
    for (const o of state.value.opponents) o.replays = watchable(o.replays, WATCHED)
    state.value.running = false
    save(members, state.value)
  }

  return { state, start, reset }
}

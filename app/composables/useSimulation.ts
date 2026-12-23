import { field, mulberry32, pickOpponent } from '~~/shared/field'
import type { Member } from '~~/shared/dex'
import workerUrl from '../workers/sim.worker.ts?worker&url'

interface Simulation {
  running: boolean
  total: number
  games: number
  wins: number
  /** Games, wins (a tie is half a win) and ties against each team of the field, in the field's order, with the first games kept to watch. */
  opponents: { games: number, wins: number, ties?: number, replays: Replay[] }[]
  /** How many background threads are playing. */
  threads?: number
  /** This browser refused to start background threads, so no game was played. */
  blocked?: boolean
}

export interface Replay { game: number, won: boolean, tied?: boolean, seat: 'p1' | 'p2', log: string[] }
/** One game to play: which opponent, with which luck, from which seat, and whether to keep its log. */
export interface Job { game: number, opponent: number, seed: number, swap: boolean, keep: boolean }
/** How many games per opponent are kept to watch. */
const KEPT = 10
/** Games run on this many threads at most: more starves the page on big machines and gains little. */
const MAX_WORKERS = 8

const empty = (): Simulation => ({ running: false, total: 0, games: 0, wins: 0, opponents: field.map(() => ({ games: 0, wins: 0, ties: 0, replays: [] })) })
let run = 0
let pool: Worker[] = []

const KEY = 'simulation-v1'

/** The last finished simulation, if it was played with this very team against today's field. */
function load(team: Member[]): Simulation {
  try {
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
    // The whole schedule is drawn up front from a fixed seed: the same team always gets the same
    // games, whatever order the threads finish them in, so two runs can be compared.
    const random = mulberry32(1)
    const kept = field.map(() => 0)
    const jobs: Job[] = Array.from({ length: total }, (_, game) => {
      const opponent = pickOpponent(random)
      return { game, opponent, seed: Math.floor(random() * 2 ** 31), swap: game % 2 === 1, keep: kept[opponent]!++ < KEPT }
    })
    const played = new Set<number>()

    function record(job: Job, result: number, log: string[]) {
      if (mine !== run || played.has(job.game)) return
      played.add(job.game)
      const s = state.value
      const o = s.opponents[job.opponent]!
      s.games++
      s.wins += result
      o.games++
      o.wins += result
      if (result === 0.5) o.ties = (o.ties ?? 0) + 1
      if (!job.keep) return
      // markRaw: a log is hundreds of lines nobody edits, so it stays out of Vue's change tracking.
      o.replays.push(markRaw({ game: job.game, won: result === 1, tied: result === 0.5, seat: job.swap ? 'p2' : 'p1', log }))
      o.replays.sort((a, b) => a.game - b.game)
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
        worker.onmessage = ({ data }: MessageEvent<{ job: Job, result: number, log: string[] }>) => {
          record(data.job, data.result, data.log)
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
    state.value.running = false
    save(members, state.value)
  }

  return { state, start, reset }
}

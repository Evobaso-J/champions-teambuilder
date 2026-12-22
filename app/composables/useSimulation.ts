import { field, mulberry32, pickOpponent } from '~~/shared/field'
import type { Member } from '~~/shared/dex'

interface Simulation {
  running: boolean
  total: number
  games: number
  wins: number
  /** Games and wins against each team of the field, in the field's order. */
  opponents: { games: number, wins: number }[]
}

const empty = (): Simulation => ({ running: false, total: 0, games: 0, wins: 0, opponents: field.map(() => ({ games: 0, wins: 0 })) })
let run = 0

/** Simulated games of the current team against the field, played in this browser. */
export function useSimulation() {
  const state = useState<Simulation>('simulation', empty)

  function reset() {
    run++
    state.value = empty()
  }

  async function start(team: Member[], total: number) {
    const mine = ++run
    state.value = { ...empty(), running: true, total }
    // The simulator is several megabytes: it is fetched the first time a simulation starts.
    const { playGame } = await import('~~/shared/sim')
    const members: Member[] = JSON.parse(JSON.stringify(team))
    // A fixed seed: the same team always gets the same games, so two runs can be compared.
    const random = mulberry32(1)
    for (let g = 0; g < total && mine === run; g++) {
      const i = pickOpponent(random)
      const seed = Math.floor(random() * 2 ** 31)
      // Seats alternate so the team does not always play from the same side.
      const result = g % 2 ? 1 - playGame(field[i]!.members, members, seed) : playGame(members, field[i]!.members, seed)
      // shortcut: games run on the main thread, one per tick; move them to a Web Worker if the page feels stuck.
      await new Promise(resolve => setTimeout(resolve))
      if (mine !== run) return
      const s = state.value
      s.games++
      s.wins += result
      s.opponents[i]!.games++
      s.opponents[i]!.wins += result
    }
    if (mine === run) state.value.running = false
  }

  return { state, start, reset }
}

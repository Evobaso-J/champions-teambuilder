import { margin, playable } from '~~/shared/field'

/** Every game between two top teams has one winner, so together they average exactly half. */
const average = 50
/** A good team is within this many points of the common teams' average. */
const TOLERANCE = 3
const target = average - TOLERANCE

/** The simulated win rate as the page states it: the rate, its margin of error and where it stands against the target. */
export function useWinRate() {
  const team = useTeam()
  const { state } = useSimulation()
  /** The numbers are shown once the run is over: while it plays they jump about, and a jumping number reads as a result. */
  const done = computed(() => state.value.games > 0 && !state.value.running)
  const ready = computed(() => playable(team.value))
  /** What the team lacks to be simulated, as the key of its message. */
  const need = computed(() => (team.value.length < 2 ? 'winrate.needTwo' : 'winrate.needMoves'))
  const rate = computed(() => (state.value.games ? state.value.wins / state.value.games : 0))
  const percent = computed(() => Math.round(100 * rate.value))
  const error = computed(() => Math.round(margin(rate.value, state.value.games)))
  const low = computed(() => Math.max(0, percent.value - error.value))
  const high = computed(() => Math.min(100, percent.value + error.value))
  /** Above or below the target, and whether the interval leaves that open. */
  const reading = computed(() =>
    `${percent.value >= target ? 'above' : 'below'}${low.value < target && high.value >= target ? 'Unsure' : 'Sure'}`)
  /** Set by the first change of the team: a team that was already there when the page opened is not played unasked. */
  const auto = useState('auto-run', () => false)
  /** After a change the run starts by itself: until its result is there, its progress is what there is to show. */
  const waiting = computed(() => ready.value && !done.value && !state.value.blocked && (auto.value || state.value.running))
  /** A team the page opened with, and no result for it: the run waits to be asked for. */
  const idle = computed(() => ready.value && !done.value && !state.value.blocked && !waiting.value)
  /** The same words for the bar's name and the line under it. */
  const progress = computed(() => ({ games: gamesText(state.value.games), total: gamesText(state.value.total || RUN_GAMES) }))
  return { average, target, done, ready, need, auto, waiting, idle, progress, percent, error, low, high, reading }
}

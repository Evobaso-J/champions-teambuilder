// Plays simulated games off the main thread, one per message. The page runs several of these at once.
import { field } from '~~/shared/field'
import { playGame } from '~~/shared/sim'
import type { Member } from '~~/shared/dex'
import type { Job } from '~~/app/composables/useSimulation'

addEventListener('message', (event: MessageEvent<{ job: Job, team: Member[] }>) => {
  const { job, team } = event.data
  let log: string[] = []
  const keep = job.keep ? (lines: string[]) => (log = lines) : undefined
  const foe = field[job.opponent]!.members
  // Seats alternate so the team does not always play from the same side.
  const result = job.swap ? 1 - playGame(foe, team, job.seed, keep) : playGame(team, foe, job.seed, keep)
  ;(self as unknown as Worker).postMessage({ job, result, log })
})

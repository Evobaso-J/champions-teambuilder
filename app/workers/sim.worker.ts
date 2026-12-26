// Plays simulated games off the main thread, one per message. The page runs several of these at once.
import { field } from '~~/shared/field'
import { errors, falls } from '~~/shared/reasons'
import { judged, playGame, settings } from '~~/shared/sim'
import type { Member } from '~~/shared/dex'
import type { Job } from '~~/shared/field'
import type { Battle } from '@pkmn/sim'

addEventListener('message', (event: MessageEvent<{ job: Job, team: Member[] }>) => {
  const { job, team } = event.data
  let log: string[] = []
  const keep = (lines: string[]) => (log = lines)
  const seat = job.swap ? 'p2' : 'p1'
  // The four the user's side brought and the foe's two leads, read off the battle once it has started.
  let brought: string[] | undefined
  let foeLead: string[] = []
  const see = (battle: Battle) => {
    if (brought) return
    brought = battle[seat].pokemon.map(p => p.set.species!)
    foeLead = battle[seat].foe.pokemon.slice(0, 2).map(p => p.set.species!)
  }
  settings.four = job.bring ? { [seat]: job.bring } : {}
  // Both sides count: a game the foe throws away is no better to watch.
  let waste = 0
  const judge = job.judge ? (battle: Battle, side: Battle['sides'][number], choice: string) => void (waste += judged(battle, side, choice)) : undefined
  const foe = field[job.opponent]!.members
  // Seats alternate so the team does not always play from the same side.
  const result = job.swap ? 1 - playGame(foe, team, job.seed, keep, see, judge) : playGame(team, foe, job.seed, keep, see, judge)
  // Only a judged game can be kept to watch: the others send no log, hundreds of lines each.
  ;(self as unknown as Worker).postMessage({ job, result, brought: brought ?? [], foeLead, falls: falls(log, seat), ...job.judge && { log, errors: errors(log), waste } })
})

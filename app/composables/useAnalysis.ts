import { matchups, roles, speeds, typeChart } from '~~/shared/analysis'
import { THREATS } from '~~/shared/advice'
import { meta } from '~~/shared/dex'

function analysis() {
  const team = useTeam()
  const threats = meta.pokemon.slice(0, THREATS)
  return {
    chart: computed(() => typeChart(team.value)),
    roles: computed(() => roles(team.value)),
    matchups: computed(() => matchups(team.value, threats)),
    speeds: computed(() => speeds(team.value, threats)),
  }
}

let shared: ReturnType<typeof analysis> | undefined

/** Everything the analysis screens show, recomputed when the team changes. */
export function useAnalysis() {
  // One set for the page, in a scope of its own: screens come and go, and each would compute it all again.
  return shared ??= effectScope(true).run(analysis)!
}

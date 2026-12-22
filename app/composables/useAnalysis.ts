import { matchups, roles, speeds, typeChart } from '~~/shared/analysis'
import { THREATS } from '~~/shared/advice'
import { meta } from '~~/shared/dex'

/** Everything the analysis tabs show, recomputed when the team changes. */
export function useAnalysis() {
  const team = useTeam()
  const threats = meta.pokemon.slice(0, THREATS)
  return {
    chart: computed(() => typeChart(team.value)),
    roles: computed(() => roles(team.value)),
    matchups: computed(() => matchups(team.value, threats)),
    speeds: computed(() => speeds(team.value, threats)),
  }
}

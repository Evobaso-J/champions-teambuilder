import { matchups, roles, speeds, threatMember, typeChart } from '~~/shared/analysis'
import { THREATS } from '~~/shared/advice'
import { STATS, meta } from '~~/shared/dex'
import type { Member } from '~~/shared/dex'

function analysis() {
  const team = useTeam()
  /** The threats whose spread was opened to change, by name. They last for this visit: the data they start from is refreshed daily. */
  const spreads = ref<Record<string, Member>>({})
  /** The most used Pokémon, with the spreads set here. One that is not the most common has no share of sets. */
  const threats = computed(() => meta.pokemon.slice(0, THREATS).map((threat) => {
    const own = spreads.value[threat.name]
    if (!own || (own.nature === threat.nature && STATS.every(s => own.sp[s] === threat.spread[s]))) return threat
    return { ...threat, nature: own.nature, spread: { ...own.sp }, spreadShare: undefined }
  }))
  /** Gives a threat a spread of its own to edit, from the one it has. */
  function tryThreat(name: string) {
    const threat = threats.value.find(p => p.name === name)
    if (threat) spreads.value[name] ??= { ...threatMember(threat), sp: { ...threat.spread } }
  }
  return {
    threats,
    spreads,
    tryThreat,
    chart: computed(() => typeChart(team.value)),
    roles: computed(() => roles(team.value)),
    matchups: computed(() => matchups(team.value, threats.value)),
    speeds: computed(() => speeds(team.value, threats.value)),
  }
}

let shared: ReturnType<typeof analysis> | undefined

/** Everything the analysis screens show, recomputed when the team or a threat's spread changes. */
export function useAnalysis() {
  // One set for the page, in a scope of its own: screens come and go, and each would compute it all again.
  return shared ??= effectScope(true).run(analysis)!
}

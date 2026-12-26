import { field } from '~~/shared/field'
import { exposedTypes, fasterThreats, koCounts, problems, unanswered, withKo } from '~~/shared/problems'
import type { Problem } from '~~/shared/problems'
import { weights } from '~~/shared/reasons'
import type { Analysis } from './useScreen'

function report() {
  const { t } = useI18n()
  const team = useTeam()
  const { state } = useSimulation()
  const { done, percent } = useWinRate()
  const { chart, roles, matchups, speeds } = useAnalysis()

  /** The member being edited, by its place in the team; the team's management and the advice, open or not. */
  const editing = ref(-1)
  const managing = ref(false)
  const advising = ref(false)

  /** For each member, how many threats have a sure knockout on it. */
  const kos = computed(() => koCounts(team.value, matchups.value))
  /** The Pokémon the team loses most with when it is brought, if any stands out of the noise. */
  const costly = computed(() => (done.value ? weights(state.value.opponents.map(o => o.why), state.value.opponents).find(w => w.gap < 0) : undefined))

  const index = (species?: string) => team.value.findIndex(m => m.species === species)
  /** A problem's one action: edit the member it points at, or ask for advice when it points at none. */
  function action(member: number) {
    return member >= 0
      ? { icon: 'i-lucide-pencil', label: t('team.edit', { name: team.value[member]!.species }), run: () => { editing.value = member } }
      : { icon: 'i-lucide-sparkles', label: t('advice.ask'), run: () => { advising.value = true } }
  }
  /** The member most threats knock out, if any does. */
  const exposed = computed(() => (Math.max(0, ...kos.value) ? kos.value.indexOf(Math.max(...kos.value)) : -1))

  /** Title of a problem with its numbers, the label of its full analysis and its action. */
  function card(p: Problem) {
    switch (p.kind) {
      case 'noAnswer': return {
        title: t('problems.noAnswer.title', { total: p.total }, p.count),
        more: t('problems.all', { n: p.total }),
        // No member to point at: the team lacks a hit, and which one to add is a question for the advice.
        action: action(-1),
      }
      case 'ko': return {
        title: t('problems.ko.title', { total: p.total }, p.count),
        more: t('problems.all', { n: p.total }),
        action: action(exposed.value),
      }
      case 'type': return {
        title: t('problems.type.title', { weak: p.weak, type: p.type }, p.resist),
        more: t('nav.types'),
        // The weakest member: the one the type hits hardest.
        action: action(index(p.members.reduce((a, b) => (b.mult > a.mult ? b : a)).name)),
      }
      case 'roles': return { title: t('problems.roles.title', { total: p.total }, p.missing.length), more: t('nav.roles'), action: action(-1) }
      case 'speed': return { title: t('problems.speed.title', p.faster.length), more: t('nav.speed'), action: action(-1) }
      case 'winrate': return {
        // Counts from tally(): whole numbers, so the plural below always finds its form.
        title: t(p.tied ? 'problems.winrate.titleTied' : 'problems.winrate.title', p),
        more: t('problems.teams', { n: field.length }),
        action: action(index(costly.value?.mine)),
      }
    }
  }

  const list = computed(() => problems(
    { team: team.value, matchups: matchups.value, chart: chart.value, roles: roles.value, speeds: speeds.value },
    // A run in progress has too few games to name a worst opponent.
    state.value.running ? [] : state.value.opponents,
  ).map(p => ({ ...p, ...card(p) })))

  /** What each analysis found, as its badge writes it. */
  const counts = computed<Record<Analysis, { text: string, bad: boolean }>>(() => {
    const of = (n: number, total: number) => ({ text: `${n}/${total}`, bad: n > 0 })
    return {
      threats: of(new Set([...unanswered(matchups.value), ...withKo(matchups.value)]).size, matchups.value.length),
      winrate: { text: done.value ? `${percent.value}%` : '–', bad: false },
      types: of(exposedTypes(chart.value).length, chart.value.length),
      roles: of(roles.value.filter(r => !r.members.length).length, roles.value.length),
      speed: of(fasterThreats(speeds.value).length, speeds.value.filter(r => !r.mine).length),
    }
  })

  return { editing, managing, advising, kos, costly, list, counts }
}

let shared: ReturnType<typeof report> | undefined

/** The home's report and the sheets it opens: one for the page, so an analysis can open the same sheets. */
export function useReport() {
  return shared ??= effectScope(true).run(report)!
}

<script setup lang="ts">
import { field } from '~~/shared/field'
import { problems, unanswered } from '~~/shared/problems'
import type { Problem } from '~~/shared/problems'

const { t } = useI18n()
const team = useTeam()
const { go } = useScreen()
const { state } = useSimulation()
const { chart, roles, matchups, speeds } = useAnalysis()

/** Title and detail of a problem, with its numbers. */
function sentence(p: Problem) {
  switch (p.kind) {
    case 'noAnswer': return {
      title: t('problems.noAnswer.title', { total: p.total }, p.count),
      detail: t('problems.noAnswer.detail', { names: listText(p.names) }),
    }
    case 'ko': return {
      title: t('problems.ko.title', { total: p.total }, p.count),
      detail: t('problems.ko.detail', { ...p.worst, exposed: p.exposed.name, count: p.exposed.count, total: p.total }),
    }
    case 'type': return {
      title: t('problems.type.title', { weak: p.weak, type: p.type }, p.resist),
      detail: t('problems.type.detail', { members: p.members.map(m => `${m.name} ×${m.mult}`).join(', ') }),
    }
    case 'roles': return {
      title: t('problems.roles.title', { total: p.total }, p.missing.length),
      detail: t('problems.roles.detail', { names: listText(p.missing.map(id => shortRole(t(`roles.${id}`)))) }),
    }
    case 'speed': return {
      title: t('problems.speed.title', p.faster.length),
      detail: t('problems.speed.detail', { names: p.faster.map(r => `${r.name} ${r.speed}`).join(', '), ...p.fastest }),
    }
    case 'winrate': {
      const foe = field[p.opponent]!
      return {
        // Counts from tally(): whole numbers, so the plural below always finds its form.
        title: t(p.tied ? 'problems.winrate.titleTied' : 'problems.winrate.title', { ...p, title: t('winrate.opponent', { rank: foe.rank, record: foe.record }) }),
        detail: t('problems.winrate.detail', { names: foe.members.map(m => m.species).join(', ') }, p.games),
      }
    }
  }
}

const list = computed(() => problems(
  { team: team.value, matchups: matchups.value, chart: chart.value, roles: roles.value, speeds: speeds.value },
  // A run in progress has too few games to name a worst opponent.
  state.value.running ? [] : state.value.opponents,
).map(p => ({ screen: p.screen, ...sentence(p) })))
const answered = computed(() => !unanswered(matchups.value).length)
</script>

<template>
  <section
    aria-labelledby="problems-heading"
    class="overflow-hidden rounded-lg border"
    :class="list.length ? 'border-error/30' : 'border-default'"
  >
    <div
      class="px-3 pb-2 pt-3"
      :class="list.length ? 'bg-error/10 text-error' : 'bg-elevated/50'"
    >
      <h2
        id="problems-heading"
        class="font-bold"
      >
        {{ t('problems.heading') }}
      </h2>
      <p class="text-xs">
        {{ t('problems.intro', list.length) }}
      </p>
    </div>
    <ol>
      <li
        v-for="(p, i) in list"
        :key="i"
        class="border-t border-error/30"
      >
        <button
          type="button"
          class="flex min-h-11 w-full gap-2.5 p-3 text-left -outline-offset-2"
          @click="go(p.screen)"
        >
          <span
            aria-hidden="true"
            class="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-inverted"
          >{{ i + 1 }}</span>
          <span class="min-w-0 flex-1">
            <strong class="block font-semibold">{{ p.title }}</strong>
            <span class="mt-0.5 block text-[13px] leading-[18px] text-toned">{{ p.detail }}</span>
            <span class="mt-1 block text-xs font-semibold text-error underline">{{ t('problems.open', { where: t(`nav.${p.screen}`) }) }}</span>
          </span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-4 shrink-0 self-center text-error"
          />
        </button>
      </li>
    </ol>
    <p
      v-if="answered"
      class="flex items-start gap-2 border-t px-3 py-2.5 text-[13px] leading-[18px] text-success"
      :class="list.length ? 'border-error/30' : 'border-default'"
    >
      <UIcon
        name="i-lucide-check"
        class="mt-px size-4 shrink-0"
      />
      <span><strong>{{ t('problems.good') }}</strong> {{ t('problems.goodText', { n: matchups.length }) }}</span>
    </p>
  </section>
</template>

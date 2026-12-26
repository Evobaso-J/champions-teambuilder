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
        title: t(p.tied ? 'problems.winrate.titleTied' : 'problems.winrate.title', p),
        detail: t('problems.winrate.detail', { names: foe.members.map(m => m.species).join(', ') }, p.games),
      }
    }
  }
}

const list = computed(() => problems(
  { team: team.value, matchups: matchups.value, chart: chart.value, roles: roles.value, speeds: speeds.value },
  // A run in progress has too few games to name a worst opponent.
  state.value.running ? [] : state.value.opponents,
).map(p => ({ kind: p.kind, screen: p.screen, ...sentence(p) })))
const answered = computed(() => !unanswered(matchups.value).length)
/** The problem whose detail is open, by its kind: there is at most one of each. */
const open = ref('')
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
        :key="p.kind"
        class="border-t border-error/30"
      >
        <!-- Two targets: the title opens the detail in place, the arrow goes to the problem's screen. -->
        <div class="flex">
          <button
            type="button"
            class="flex min-h-11 min-w-0 flex-1 items-center gap-2.5 py-2 pl-3 text-left -outline-offset-2"
            :aria-expanded="open === p.kind"
            :aria-controls="`problem-${p.kind}`"
            @click="open = open === p.kind ? '' : p.kind"
          >
            <span
              aria-hidden="true"
              class="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-inverted"
            >{{ i + 1 }}</span>
            <strong class="min-w-0 flex-1 text-sm font-semibold">{{ p.title }}</strong>
            <UIcon
              name="i-lucide-chevron-down"
              class="size-4 shrink-0 text-toned"
              :class="{ 'rotate-180': open === p.kind }"
            />
          </button>
          <UButton
            color="error"
            variant="ghost"
            icon="i-lucide-arrow-right"
            class="size-11 shrink-0 justify-center self-center"
            :aria-label="t('problems.open', { where: t(`nav.${p.screen}`) })"
            :title="t('problems.open', { where: t(`nav.${p.screen}`) })"
            @click="go(p.screen)"
          />
        </div>
        <p
          v-if="open === p.kind"
          :id="`problem-${p.kind}`"
          class="pb-2.5 pl-[44px] pr-3 text-[13px] leading-[18px] text-toned"
        >
          {{ p.detail }}
        </p>
      </li>
    </ol>
    <p
      v-if="answered"
      class="flex items-center gap-2 border-t px-3 py-2.5 text-[13px] leading-[18px] text-success"
      :class="list.length ? 'border-error/30' : 'border-default'"
    >
      <UIcon
        name="i-lucide-check"
        class="size-4 shrink-0"
      />
      {{ t('problems.good', { n: matchups.length }) }}
    </p>
  </section>
</template>

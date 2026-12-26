<script setup lang="ts">
import { meta } from '~~/shared/dex'
import { playable } from '~~/shared/field'

const { t } = useI18n()
const team = useTeam()
const { screen, from, go } = useScreen()
const { state, start, reset } = useSimulation()
const { list } = useReport()
const { done, auto, progress, percent, low, high } = useWinRate()

/** A change is followed by a run once the team has rested this long: an edit is many changes in a row. */
const REST = 800
let rest: ReturnType<typeof setTimeout> | undefined
/** Plays a changed team's games by itself, when it can be simulated and its result is not there yet. One run at a time: `start` ends the one before. */
function simulate() {
  clearTimeout(rest)
  if (playable(team.value) && !state.value.running && !state.value.blocked && state.value.games < RUN_GAMES) rest = setTimeout(start, REST)
}

// A simulated result belongs to the team it was played with.
watch(team, (now) => {
  saveTeam(now)
  reset()
  auto.value = true
  simulate()
}, { deep: true })

/** The problem the analysis on show was opened from, while it is still one: its action stays at hand. */
const problem = computed(() => list.value.find(p => p.kind === from.value && p.screen === screen.value))
const { baseURL } = useRuntimeConfig().app
</script>

<template>
  <UApp>
    <div class="mx-auto max-w-2xl px-4 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-3">
      <header class="flex items-center gap-3 border-b border-default pb-3">
        <img
          :src="`${baseURL}icon-192.png`"
          alt=""
          width="48"
          height="48"
          class="size-12 shrink-0"
        >
        <div class="min-w-0 flex-1">
          <h1 class="truncate text-[17px] font-bold leading-6 tracking-tight sm:text-xl">
            {{ t('title') }}
          </h1>
          <p class="text-xs leading-[18px] text-muted">
            {{ meta.format.replace('Pokémon Champions ', '') }} · {{ t('meta', { updated: new Date(meta.updated).toLocaleDateString('it', { day: 'numeric', month: 'short' }) }) }}
            <a
              :href="meta.url"
              class="-my-3.5 inline-block py-3.5 text-primary underline"
            >{{ meta.source }}</a>
          </p>
        </div>
      </header>

      <main class="pt-3.5">
        <!-- Kept in the page when hidden: an open problem is still open on the way back. -->
        <div v-show="screen === 'team'">
          <ReportHome v-if="team.length" />
          <TeamEditor />
        </div>
        <!-- Hidden, not removed, on the home: a sort order, an open row or an open replay is still there on the way back. -->
        <div v-show="screen !== 'team'">
          <div
            v-if="!team.length"
            class="space-y-3 rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted"
          >
            <p>{{ t('nav.empty') }}</p>
            <UButton
              class="min-h-11"
              @click="go('team')"
            >
              {{ t('nav.toTeam') }}
            </UButton>
          </div>
          <div
            v-else
            class="space-y-3"
          >
            <DetailNav />
            <KeepAlive>
              <AnalysisThreats v-if="screen === 'threats'" />
              <AnalysisWinRate v-else-if="screen === 'winrate'" />
              <AnalysisTypes v-else-if="screen === 'types'" />
              <AnalysisRoles v-else-if="screen === 'roles'" />
              <AnalysisSpeed v-else-if="screen === 'speed'" />
            </KeepAlive>
          </div>
        </div>
      </main>
    </div>

    <!-- Sticky, not fixed: it sits over the analysis while there is more to read, and under its end. -->
    <div
      v-if="problem"
      class="action-bar sticky bottom-0 border-t border-default bg-default pb-[env(safe-area-inset-bottom)]"
    >
      <div class="mx-auto flex max-w-2xl items-center gap-3 px-4 py-2">
        <p class="line-clamp-2 min-w-0 flex-1 text-xs leading-4 text-toned">
          {{ problem.title }}
        </p>
        <UButton
          :icon="problem.action.icon"
          class="min-h-11 max-w-[60%] shrink-0"
          @click="problem.action.run"
        >
          <span class="truncate">{{ problem.action.label }}</span>
        </UButton>
      </div>
    </div>

    <!-- The run starts by itself: its start and its result are said once, not its every game. -->
    <p
      class="sr-only"
      role="status"
    >
      {{ done ? t('winrate.bar', { percent, low, high }) : state.running ? t('winrate.started', { total: progress.total }) : '' }}
    </p>

    <!-- Always in the page: any screen opens them, and what Claude wrote stays while other screens are read. -->
    <MemberSheet />
    <AdvicePanel />
  </UApp>
</template>

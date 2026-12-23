<script setup lang="ts">
import { meta } from '~~/shared/dex'
import type { Screen } from '~/composables/useScreen'

const { t } = useI18n()
const team = useTeam()
const { screen, go } = useScreen()
const { reset } = useSimulation()

// A simulated result belongs to the team it was played with.
watch(team, (now) => {
  saveTeam(now)
  reset()
}, { deep: true })

const ICONS: Record<Screen, string> = {
  team: 'i-lucide-layout-grid',
  threats: 'i-lucide-shield',
  winrate: 'i-lucide-percent',
  types: 'i-lucide-droplet',
  roles: 'i-lucide-list-checks',
  speed: 'i-lucide-zap',
}
const { baseURL } = useRuntimeConfig().app
</script>

<template>
  <UApp>
    <!-- The bottom bar is fixed: the padding keeps the end of the page clear of it. -->
    <div class="mx-auto max-w-2xl px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-3">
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
        <UButton
          v-if="team.length"
          color="primary"
          variant="subtle"
          icon="i-lucide-sparkles"
          class="size-11 shrink-0 justify-center sm:w-auto"
          :aria-label="t('nav.advice')"
          @click="go('team', 'advice')"
        >
          <span class="hidden sm:inline">{{ t('nav.advice') }}</span>
        </UButton>
      </header>

      <main class="pt-3.5">
        <!-- Kept alive when hidden: the advice Claude wrote stays while the other screens are read. -->
        <div
          v-show="screen === 'team'"
          class="space-y-3"
        >
          <TeamEditor />
          <template v-if="team.length">
            <TeamProblems />
            <AdvicePanel id="advice" />
          </template>
        </div>
        <template v-if="screen !== 'team'">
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
          <!-- Kept alive: a sort order, an open row or an open replay is still there on the way back. -->
          <KeepAlive v-else>
            <AnalysisThreats v-if="screen === 'threats'" />
            <AnalysisWinRate v-else-if="screen === 'winrate'" />
            <AnalysisTypes v-else-if="screen === 'types'" />
            <AnalysisRoles v-else-if="screen === 'roles'" />
            <AnalysisSpeed v-else />
          </KeepAlive>
        </template>
      </main>
    </div>

    <nav
      :aria-label="t('nav.label')"
      class="fixed inset-x-0 bottom-0 border-t border-default bg-default pb-[env(safe-area-inset-bottom)]"
    >
      <div class="mx-auto flex max-w-2xl">
        <button
          v-for="id in SCREENS"
          :key="id"
          type="button"
          :aria-current="screen === id ? 'page' : undefined"
          class="-mt-px flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 border-t-2 text-[11px] leading-[14px] -outline-offset-2"
          :class="screen === id ? 'border-primary font-bold text-primary' : 'border-transparent font-medium text-toned'"
          @click="go(id)"
        >
          <UIcon
            :name="ICONS[id]"
            class="size-5"
          />
          {{ t(`nav.${id}`) }}
        </button>
      </div>
    </nav>
  </UApp>
</template>

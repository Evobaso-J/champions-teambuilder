<script setup lang="ts">
import { meta } from '~~/shared/dex'

const { t } = useI18n()
const team = useTeam()
watch(team, saveTeam, { deep: true })

const tabs = computed(() => [
  { label: t('tabs.threats'), slot: 'threats' as const },
  { label: t('tabs.winrate'), slot: 'winrate' as const },
  { label: t('tabs.types'), slot: 'types' as const },
  { label: t('tabs.roles'), slot: 'roles' as const },
  { label: t('tabs.speed'), slot: 'speed' as const },
])
</script>

<template>
  <UApp>
    <NuxtRouteAnnouncer />
    <UContainer class="max-w-2xl space-y-8 py-6">
      <header class="space-y-1">
        <h1 class="text-2xl font-bold tracking-tight">
          {{ t('title') }}
        </h1>
        <p class="text-muted">
          {{ t('subtitle') }}
        </p>
        <p class="text-xs text-dimmed">
          {{ meta.format }} · {{ t('meta', { updated: meta.updated }) }}
          <a
            :href="meta.url"
            class="underline"
          >{{ meta.source }}</a>
        </p>
      </header>

      <main class="space-y-8">
        <TeamEditor />
        <template v-if="team.length">
          <UTabs
            :items="tabs"
            :unmount-on-hide="false"
            class="w-full"
          >
            <template #threats>
              <AnalysisThreats />
            </template>
            <template #winrate>
              <AnalysisWinRate />
            </template>
            <template #types>
              <AnalysisTypes />
            </template>
            <template #roles>
              <AnalysisRoles />
            </template>
            <template #speed>
              <AnalysisSpeed />
            </template>
          </UTabs>
          <AdvicePanel />
        </template>
      </main>
    </UContainer>
  </UApp>
</template>

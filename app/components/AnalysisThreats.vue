<script setup lang="ts">
import type { StatsTable } from '@smogon/calc'
import type { Hit } from '~~/shared/analysis'
import { STATS } from '~~/shared/dex'
import { THREATS } from '~~/shared/advice'

const { t } = useI18n()
const { matchups } = useAnalysis()

/** Below half the threat's HP, two of our hits do not remove it. */
const SOLID = 50
const weak = computed(() => matchups.value.filter(m => (m.answer?.max ?? 0) < SOLID).length)
const ko = computed(() => matchups.value.filter(m => m.kos.length).length)
const range = (h: Hit) => `${h.min}–${h.max}%`
const spread = (sp: StatsTable) => STATS.filter(s => sp[s]).map(s => `${sp[s]} ${t(`stat.${s}`)}`).join(' / ')
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted">
      {{ t('threats.intro', { n: THREATS }) }}
    </p>
    <p class="text-sm font-medium">
      {{ t('threats.summary', { weak, ko }) }}
    </p>
    <ul class="space-y-2">
      <li
        v-for="m in matchups"
        :key="m.threat.name"
        class="space-y-2 rounded-lg border border-default p-3"
      >
        <div class="flex flex-wrap items-baseline justify-between gap-x-2">
          <h3 class="font-medium">
            {{ m.threat.name }}
          </h3>
          <span class="text-xs text-muted">{{ t('threats.usage', { pct: m.threat.usage, win: m.threat.winRate }) }}</span>
        </div>
        <p class="text-xs text-dimmed">
          {{ [m.threat.items[0]?.name, ...m.threat.moves.slice(0, 4).map(x => x.name)].filter(Boolean).join(' · ') }}
        </p>
        <p class="text-xs text-dimmed">
          {{ t('threats.build', { nature: m.threat.nature, spread: spread(m.threat.spread), share: m.threat.spreadShare }) }}
        </p>
        <dl class="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt class="text-xs text-muted">
              {{ t('threats.answer') }} <span class="text-dimmed">({{ t('threats.answerHint') }})</span>
            </dt>
            <dd v-if="m.answer">
              {{ t('threats.hit', { ...m.answer }) }}
              <strong :class="m.answer.max < SOLID ? 'text-error' : m.answer.min >= 100 ? 'text-success' : ''">{{ range(m.answer) }}</strong>
            </dd>
            <dd v-else>
              {{ t('threats.none') }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-muted">
              {{ t('threats.danger') }} <span class="text-dimmed">({{ t('threats.dangerHint') }})</span>
            </dt>
            <dd v-if="m.danger">
              {{ t('threats.hit', { ...m.danger }) }}
              <strong :class="m.danger.max >= 100 ? 'text-error' : ''">{{ range(m.danger) }}</strong>
            </dd>
            <dd v-else>
              {{ t('threats.none') }}
            </dd>
          </div>
        </dl>
        <div
          v-if="(m.answer?.max ?? 0) < SOLID || m.kos.length"
          class="flex flex-wrap gap-1"
        >
          <UBadge
            v-if="(m.answer?.max ?? 0) < SOLID"
            color="error"
            variant="subtle"
            icon="i-lucide-shield-off"
          >
            {{ t('threats.noAnswer') }}
          </UBadge>
          <UBadge
            v-if="m.kos.length"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
          >
            {{ t('threats.kos', { names: m.kos.join(', ') }) }}
          </UBadge>
        </div>
      </li>
    </ul>
  </div>
</template>

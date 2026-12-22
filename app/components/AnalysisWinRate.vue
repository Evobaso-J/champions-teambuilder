<script setup lang="ts">
import baseline from '~~/shared/baseline.json'
import { field, margin } from '~~/shared/field'

const { t } = useI18n()
const team = useTeam()
const { state, start, reset } = useSimulation()

// A result belongs to the team it was played with.
watch(team, reset, { deep: true })

const ready = computed(() => team.value.every(m => m.moves.length > 0))
const weight = field.reduce((sum, o) => sum + o.games, 0)
/** What the common teams score against each other with the same bot, weighted by how often they are played. */
const average = Math.round(100 * field.reduce((sum, o, i) => sum + o.games * baseline.rates[i]!, 0) / weight)
const top = Math.round(100 * Math.max(...baseline.rates))
/** A good team is within this many points of the common teams' average. */
const TOLERANCE = 3
const target = average - TOLERANCE

const rate = computed(() => (state.value.games ? state.value.wins / state.value.games : 0))
const percent = computed(() => Math.round(100 * rate.value))
const error = computed(() => Math.round(margin(rate.value, state.value.games)))
const rows = computed(() => field
  .map((o, i) => ({ names: o.members.map(m => m.species).join(', '), share: Math.round(100 * o.games / weight), ...state.value.opponents[i]! }))
  .filter(r => r.games >= 5)
  .sort((a, b) => a.wins / a.games - b.wins / b.games))
</script>

<template>
  <div class="space-y-4">
    <UAlert
      color="warning"
      variant="subtle"
      icon="i-lucide-flask-conical"
      :title="t('winrate.experimental')"
      :description="t('winrate.caveat', { agreement: baseline.agreement })"
    />
    <p class="text-sm text-muted">
      {{ t('winrate.intro', { teams: field.length }) }}
    </p>

    <p
      v-if="!ready"
      class="text-sm text-warning"
    >
      {{ t('winrate.needMoves') }}
    </p>
    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-if="state.running"
        color="neutral"
        variant="subtle"
        icon="i-lucide-square"
        @click="reset"
      >
        {{ t('winrate.stop') }}
      </UButton>
      <template v-else>
        <UButton
          icon="i-lucide-play"
          @click="start(team, 200)"
        >
          {{ t('winrate.quick') }}
        </UButton>
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-play"
          @click="start(team, 1000)"
        >
          {{ t('winrate.precise') }}
        </UButton>
      </template>
    </div>

    <UProgress
      v-if="state.running"
      :model-value="state.games"
      :max="state.total"
      :aria-label="t('winrate.progress', { games: state.games, total: state.total })"
    />

    <div
      v-if="state.games"
      class="space-y-3"
      aria-live="polite"
    >
      <div class="rounded-lg border border-default p-4">
        <p class="text-4xl font-bold tabular-nums">
          {{ percent }}% <span class="text-lg font-normal text-muted">± {{ error }}</span>
        </p>
        <p class="text-sm text-muted">
          {{ t('winrate.progress', { games: state.games, total: state.total }) }}
        </p>
      </div>
      <dl class="grid grid-cols-3 gap-2 text-center text-sm">
        <div class="rounded-lg bg-elevated/40 p-2">
          <dt class="text-xs text-muted">
            {{ t('winrate.average') }}
          </dt>
          <dd class="font-semibold tabular-nums">
            {{ average }}%
          </dd>
        </div>
        <div class="rounded-lg bg-elevated/40 p-2">
          <dt class="text-xs text-muted">
            {{ t('winrate.target') }}
          </dt>
          <dd class="font-semibold tabular-nums">
            {{ target }}%
          </dd>
        </div>
        <div class="rounded-lg bg-elevated/40 p-2">
          <dt class="text-xs text-muted">
            {{ t('winrate.top') }}
          </dt>
          <dd class="font-semibold tabular-nums">
            {{ top }}%
          </dd>
        </div>
      </dl>

      <div v-if="rows.length">
        <h3 class="mb-1 font-medium">
          {{ t('winrate.matchups') }}
        </h3>
        <ul class="divide-y divide-default text-sm">
          <li
            v-for="row in rows"
            :key="row.names"
            class="flex items-start justify-between gap-3 py-2"
          >
            <span class="min-w-0 text-muted">{{ row.names }}</span>
            <span class="shrink-0 text-right tabular-nums">
              <strong :class="row.wins / row.games < 0.4 ? 'text-error' : ''">{{ Math.round(100 * row.wins / row.games) }}%</strong>
              <span class="block text-xs text-dimmed">{{ t('winrate.of', { games: row.games }) }}</span>
            </span>
          </li>
        </ul>
      </div>
    </div>
  </div>
</template>

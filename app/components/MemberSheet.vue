<script setup lang="ts">
import { statsOf } from '~~/shared/analysis'
import { STATS, illegalMoves } from '~~/shared/dex'
import { exposedTypes } from '~~/shared/problems'

/** One member's editor, under what the analysis says about it: the knockouts it takes and the exposed types it is weak to. */
const { t } = useI18n()
const team = useTeam()
const { matchups, chart } = useAnalysis()
const { editing, kos } = useReport()

const open = computed({ get: () => !!team.value[editing.value], set: (on) => { if (!on) editing.value = -1 } })
const member = computed(() => team.value[editing.value])
const stats = computed(() => member.value && statsOf(member.value))
const illegal = computed(() => (member.value ? illegalMoves(member.value) : []))
const weak = computed(() => exposedTypes(chart.value)
  .map(row => ({ type: row.type, mult: row.mults[editing.value] ?? 1 }))
  .filter(x => x.mult > 1))
</script>

<template>
  <USlideover
    v-model:open="open"
    side="bottom"
    :title="member?.species"
    :description="t('form.legality')"
    :close="{ class: 'size-11 justify-center' }"
    :ui="{ ...SHEET, description: 'sr-only' }"
    @after:leave="refocusLater"
  >
    <template #body>
      <div
        v-if="member && stats"
        class="space-y-4"
      >
        <ul
          v-if="kos[editing] || weak.length"
          class="flex flex-wrap gap-1.5"
        >
          <li
            v-if="kos[editing]"
            class="rounded-full border border-error/30 bg-error/10 px-2.5 py-1 text-xs font-semibold text-error"
          >
            {{ t('team.ko', { n: kos[editing], total: matchups.length }) }}
          </li>
          <li
            v-for="x in weak"
            :key="x.type"
            class="rounded-full border border-error/30 bg-error/10 px-2.5 py-1 text-xs font-semibold text-error"
          >
            {{ x.type }} {{ x.mult }}×
          </li>
        </ul>
        <p
          v-if="illegal.length"
          class="flex items-center gap-1.5 text-[13px] font-medium text-error"
        >
          <UIcon
            name="i-lucide-triangle-alert"
            class="size-4 shrink-0"
          />
          {{ t('team.illegal', { moves: illegal.join(', ') }) }}
        </p>
        <dl class="grid grid-cols-6 gap-1 text-center">
          <div
            v-for="s in STATS"
            :key="s"
            class="rounded-md bg-elevated py-1"
          >
            <dt class="text-[11px] leading-[14px] text-toned">
              {{ t(`stat.${s}`) }}
            </dt>
            <dd class="font-bold tabular-nums">
              {{ stats[s] }}
            </dd>
          </div>
        </dl>
        <MemberForm :member="member" />
      </div>
    </template>
    <template #footer>
      <UButton
        block
        class="min-h-11"
        @click="editing = -1"
      >
        {{ t('form.done') }}
      </UButton>
    </template>
  </USlideover>
</template>

<script setup lang="ts">
import { statsOf } from '~~/shared/analysis'
import type { StatID } from '@smogon/calc'
import { toID } from '@smogon/calc'
import { NATURES, SP_MAX, SP_TOTAL, STATS, gen } from '~~/shared/dex'
import type { Member } from '~~/shared/dex'

/** A member's spread: its nature and its stat points. The form has it, and so has a threat's detail, to try a spread against it. */
const props = defineProps<{ member: Member, /** Only the nature and the Speed points: the rest of the spread is not known or does not matter. */ speedOnly?: boolean }>()
const { t } = useI18n()

// Edits go straight to the team, so the analysis on show follows every change.
const m = computed(() => props.member)
const used = computed(() => STATS.reduce((sum, s) => sum + m.value.sp[s], 0))
const stats = computed(() => statsOf(m.value))
const left = computed(() => SP_TOTAL - used.value)
/** Every nature with what it raises and lowers, so the choice does not need to be known by heart. */
const natures = computed(() => NATURES.map((name) => {
  const { plus, minus } = gen.natures.get(toID(name)) ?? {}
  const effect = plus && minus && plus !== minus ? `+${t(`stat.${plus}`)} −${t(`stat.${minus}`)}` : t('form.neutral')
  return { label: `${name} (${effect})`, value: name }
}))
/** Sets a stat's points within its cap and the points still to spend. */
function setPoints(stat: StatID, value: number) {
  const most = Math.min(SP_MAX, m.value.sp[stat] + Math.max(0, left.value))
  m.value.sp[stat] = Math.max(0, Math.min(most, Math.round(value) || 0))
}
const search = computed(() => ({ placeholder: t('form.search') }))
/** One size for every picker: 44 px tall, like its options. */
const picker = { base: 'min-h-11', item: 'min-h-11' }
</script>

<template>
  <div class="space-y-5">
    <UFormField :label="t('form.nature')">
      <USelectMenu
        v-model="m.nature"
        :items="natures"
        value-key="value"
        :search-input="search"
        :ui="picker"
        size="xl"
        class="w-full"
      />
    </UFormField>

    <fieldset class="space-y-1">
      <legend class="flex w-full items-center justify-between text-sm font-medium">
        {{ t('form.points') }}
        <UBadge
          v-if="!speedOnly"
          :color="left < 0 ? 'error' : left === 0 ? 'neutral' : 'primary'"
          variant="subtle"
          aria-live="polite"
        >
          {{ left < 0 ? t('form.over', { n: -left }) : t('form.left', { n: left }) }}
        </UBadge>
      </legend>
      <div
        v-for="s in (speedOnly ? ['spe' as const] : STATS)"
        :key="s"
        class="grid grid-cols-[3.25rem_2.75rem_minmax(0,1fr)_2.75rem_1.75rem] items-center gap-2"
      >
        <span class="leading-tight">
          <span class="block text-xs text-muted">{{ t(`stat.${s}`) }}</span>
          <span class="block font-semibold tabular-nums">{{ stats[s] }}</span>
        </span>
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-minus"
          class="size-11 justify-center"
          :disabled="m.sp[s] <= 0"
          :aria-label="t('form.less', { stat: t(`stat.${s}`) })"
          @click="setPoints(s, m.sp[s] - 1)"
        />
        <USlider
          :model-value="m.sp[s]"
          :min="0"
          :max="SP_MAX"
          :aria-label="t('form.pointsOf', { stat: t(`stat.${s}`) })"
          class="py-4"
          :ui="{ thumb: 'size-7' }"
          @update:model-value="setPoints(s, Number($event))"
        />
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-plus"
          class="size-11 justify-center"
          :disabled="m.sp[s] >= SP_MAX || left <= 0"
          :aria-label="t('form.more', { stat: t(`stat.${s}`) })"
          @click="setPoints(s, m.sp[s] + 1)"
        />
        <span class="text-right text-sm tabular-nums">{{ m.sp[s] }}</span>
      </div>
    </fieldset>
  </div>
</template>

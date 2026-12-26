<script setup lang="ts">
/** The win rate on a bar from 0 to 100, with its margin of error and the target. `labelled` writes the target under its mark. */
defineProps<{ labelled?: boolean }>()
const { t } = useI18n()
const { percent, low, high, target, reading } = useWinRate()
</script>

<template>
  <!-- Drawn from the numbers its name states in words. -->
  <span
    role="img"
    :aria-label="`${t('winrate.bar', { percent, low, high })} ${t(`winrate.${reading}`, { target })}`"
    class="relative block"
    :class="labelled ? 'h-[30px]' : 'h-5'"
  >
    <span class="absolute inset-x-0 top-1.5 h-2 rounded-full bg-accented/60" />
    <span
      class="absolute top-1.5 h-2 bg-inverted/40"
      :style="{ left: `${low}%`, width: `${high - low}%` }"
    />
    <span
      class="absolute top-0.5 -ml-px h-4 w-[3px] rounded-sm bg-inverted"
      :style="{ left: `${percent}%` }"
    />
    <span
      class="absolute top-0 h-5 border-l-2 border-dashed border-(--ui-text-toned)"
      :style="{ left: `${target}%` }"
    />
    <span
      v-if="labelled"
      class="absolute top-[18px] -translate-x-full whitespace-nowrap pr-0.5 text-[11px] leading-3 text-toned"
      :style="{ left: `${target}%` }"
    >{{ t('winrate.target', { target }) }}</span>
  </span>
</template>

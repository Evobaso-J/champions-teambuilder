<script setup lang="ts">
import type { Hit } from '~~/shared/analysis'

/** One cell of the threats' grid: the threat's best hit into one member, in % of its HP, or with `dealt` the member's into it. */
defineProps<{ hit: Hit | null, dealt?: boolean }>()
const { t } = useI18n()
</script>

<template>
  <span
    class="flex h-[38px] flex-col items-center justify-center rounded text-[11px] font-bold leading-[13px] tabular-nums ring-1 ring-inset ring-black/10"
    :style="heat(hit, dealt)"
  >
    <template v-if="hit">
      <span v-if="sure(hit)">{{ t('threats.ko') }}</span>
      <span>{{ hit.max }}<span class="sr-only">%</span></span>
    </template>
    <template v-else>–</template>
  </span>
</template>

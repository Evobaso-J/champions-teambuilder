<script setup lang="ts">
import type { Member } from '~~/shared/dex'

/** The nature and all the stat points behind a number on show. */
defineProps<{ nature: string, sp: Member['sp'] }>()
const { t } = useI18n()
</script>

<template>
  <span class="block break-words text-[10px] font-normal leading-3 text-toned">{{ t('speed.set', { nature, spread: spreadText(sp, s => t(`stat.${s}`)) }) }}</span>
</template>

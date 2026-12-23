<script setup lang="ts">
defineProps<{ type: string }>()
</script>

<template>
  <span
    class="inline-flex items-center justify-center rounded px-1.5 text-[11px] font-bold leading-4 text-white"
    :style="{ backgroundColor: TYPE_COLOR[type] }"
  >{{ type }}</span>
</template>

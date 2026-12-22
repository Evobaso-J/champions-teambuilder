<script setup lang="ts">
defineProps<{ type: string }>()
</script>

<template>
  <span
    class="inline-block rounded px-1.5 py-0.5 text-xs font-medium text-white"
    :style="{ backgroundColor: TYPE_COLOR[type] }"
  >{{ type }}</span>
</template>

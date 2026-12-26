<script setup lang="ts">
/** Opens every analysis screen: what it is, what it found, and the count behind the finding. */
defineProps<{ title: string, verdict?: string, count: string, bad: boolean }>()
</script>

<template>
  <div class="flex items-center gap-2.5">
    <div class="min-w-0 flex-1">
      <h2 class="text-lg font-bold">
        {{ title }}
      </h2>
      <p
        v-if="verdict"
        class="text-[13px] font-medium leading-[18px] text-toned"
      >
        {{ verdict }}
      </p>
    </div>
    <UBadge
      :color="bad ? 'error' : 'neutral'"
      variant="subtle"
      class="shrink-0 rounded-full px-2.5 text-[13px] font-bold tabular-nums"
    >
      {{ count }}
    </UBadge>
  </div>
</template>

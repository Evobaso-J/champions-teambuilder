<script setup lang="ts">
const { t } = useI18n()
const { speeds } = useAnalysis()
const trickRoom = ref(false)
const rows = computed(() => (trickRoom.value ? [...speeds.value].reverse() : speeds.value))
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted">
      {{ t('speed.intro') }}
    </p>
    <USwitch
      v-model="trickRoom"
      :label="t('speed.trickRoom')"
    />
    <ol class="space-y-1">
      <li
        v-for="row in rows"
        :key="`${row.mine}${row.name}`"
        class="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-sm"
        :class="row.mine ? 'bg-primary/10 font-medium' : 'bg-elevated/40'"
      >
        <span class="min-w-0 truncate">
          {{ row.name }}
          <UBadge
            v-if="row.mine"
            size="sm"
            variant="subtle"
          >{{ t('speed.yours') }}</UBadge>
        </span>
        <span class="tabular-nums">{{ row.min === undefined ? row.speed : `${row.min}–${row.speed}` }}</span>
      </li>
    </ol>
  </div>
</template>

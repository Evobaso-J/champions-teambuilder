<script setup lang="ts">
/** Over every analysis: the way back to the report, and the other four one tap away. */
const { t } = useI18n()
const { screen, from, go } = useScreen()
</script>

<template>
  <nav
    :aria-label="t('nav.label')"
    class="flex gap-1"
  >
    <UButton
      color="neutral"
      variant="outline"
      icon="i-lucide-arrow-left"
      class="size-11 shrink-0 justify-center"
      :aria-label="t('nav.back')"
      :title="t('nav.back')"
      @click="go('team')"
    />
    <button
      v-for="id in ANALYSES"
      :key="id"
      type="button"
      class="min-h-11 min-w-0 flex-1 rounded-lg border text-xs -outline-offset-2 min-[380px]:text-[13px]"
      :class="screen === id ? 'border-inverted bg-inverted font-semibold text-inverted' : 'border-default font-medium'"
      :aria-current="screen === id ? 'page' : undefined"
      @click="go(id, from)"
    >
      {{ t(`nav.${id}`) }}
    </button>
  </nav>
</template>

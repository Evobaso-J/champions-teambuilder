<script setup lang="ts">
/** A screen's explanations, one tap away: closed until asked for. */
const { t } = useI18n()
const open = ref(false)
const id = useId()
</script>

<template>
  <section class="rounded-lg border border-default">
    <button
      type="button"
      class="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm font-semibold -outline-offset-2"
      :aria-expanded="open"
      :aria-controls="id"
      @click="open = !open"
    >
      {{ t('help') }}
      <UIcon
        name="i-lucide-chevron-down"
        class="size-4 shrink-0"
        :class="{ 'rotate-180': open }"
      />
    </button>
    <div
      v-if="open"
      :id="id"
      class="space-y-2 px-3 pb-3 text-[13px] leading-[18px] text-toned"
    >
      <slot />
    </div>
  </section>
</template>

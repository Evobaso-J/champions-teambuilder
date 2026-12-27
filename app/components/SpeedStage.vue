<script setup lang="ts">
/** A Speed stage, from −6 to +6. */
const stage = defineModel<number>({ required: true })
defineProps<{ label: string }>()
const { t } = useI18n()
const LIMIT = 6

/** A new stage can move its row along the ladder, and a moved button loses focus: it takes it back. */
async function step(by: number, event: MouseEvent) {
  const button = event.currentTarget as HTMLElement
  stage.value += by
  await nextTick()
  button.focus()
}
</script>

<template>
  <div
    role="group"
    :aria-label="label"
    class="flex items-center rounded-lg border border-accented"
  >
    <button
      type="button"
      class="flex size-11 items-center justify-center rounded-lg disabled:text-dimmed"
      :disabled="stage <= -LIMIT"
      :aria-label="t('speed.lower')"
      @click="step(-1, $event)"
    >
      <UIcon
        name="i-lucide-minus"
        class="size-4"
      />
    </button>
    <output class="w-7 text-center text-sm font-bold tabular-nums">{{ stage > 0 ? `+${stage}` : stage < 0 ? `−${-stage}` : 0 }}</output>
    <button
      type="button"
      class="flex size-11 items-center justify-center rounded-lg disabled:text-dimmed"
      :disabled="stage >= LIMIT"
      :aria-label="t('speed.raise')"
      @click="step(1, $event)"
    >
      <UIcon
        name="i-lucide-plus"
        class="size-4"
      />
    </button>
  </div>
</template>

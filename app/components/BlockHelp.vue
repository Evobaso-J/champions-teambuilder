<script setup lang="ts">
/** A block's title row with its explanation behind a "?": closed until asked for. `label` names the button. */
defineProps<{ label: string }>()
const open = ref(false)
const id = useId()
</script>

<template>
  <div>
    <div class="flex min-h-11 items-center justify-between gap-2">
      <slot />
      <button
        type="button"
        class="-mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-lg -outline-offset-2"
        :aria-expanded="open"
        :aria-controls="id"
        :aria-label="label"
        @click="open = !open"
      >
        <span
          aria-hidden="true"
          class="flex size-[22px] items-center justify-center rounded-full border border-(--ui-text-dimmed) text-[13px] font-semibold text-toned"
        >?</span>
      </button>
    </div>
    <p
      v-if="open"
      :id="id"
      class="pb-1.5 text-xs leading-[18px] text-toned"
    >
      <slot name="help" />
    </p>
  </div>
</template>

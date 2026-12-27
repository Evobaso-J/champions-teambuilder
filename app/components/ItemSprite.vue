<script setup lang="ts">
import { toID } from '@smogon/calc'
import ids from '~~/shared/items.json'

/** An item's icon, beside its name: it is decoration, and takes no room when the item has none. The caller sets the size with a class. */
const props = defineProps<{ item: string }>()

/** Columns of public/items.webp, as scripts/sprite-sheet.py lays it out. */
const COLS = 20
const rows = Math.ceil(ids.length / COLS)
const sheet = `url(${useRuntimeConfig().app.baseURL}items.webp)`
const style = computed(() => {
  const i = ids.indexOf(toID(props.item))
  return i < 0
    ? undefined
    : {
        backgroundImage: sheet,
        backgroundSize: `${COLS * 100}% ${rows * 100}%`,
        backgroundPosition: `${(i % COLS) / (COLS - 1) * 100}% ${Math.floor(i / COLS) / (rows - 1) * 100}%`,
      }
})
</script>

<template>
  <span
    v-if="style"
    aria-hidden="true"
    class="inline-block shrink-0 align-middle [image-rendering:pixelated]"
    :style="style"
  />
</template>

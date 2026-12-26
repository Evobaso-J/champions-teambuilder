<script setup lang="ts">
import { toID } from '@smogon/calc'
import ids from '~~/shared/sprites.json'

/** The caller sets the size with a class: `size-10`. With a `name` the sprite stands for the Pokémon, alone: it is then read out and shown on hover. */
const props = defineProps<{ species: string, name?: string }>()

/** Columns of public/sprites.webp, as scripts/sprite-sheet.py lays it out. */
const COLS = 20
const rows = Math.ceil(ids.length / COLS)
const sheet = `url(${useRuntimeConfig().app.baseURL}sprites.webp)`
const style = computed(() => {
  const i = ids.indexOf(toID(props.species))
  return i < 0
    ? {}
    : {
        backgroundImage: sheet,
        backgroundSize: `${COLS * 100}% ${rows * 100}%`,
        backgroundPosition: `${(i % COLS) / (COLS - 1) * 100}% ${Math.floor(i / COLS) / (rows - 1) * 100}%`,
      }
})
</script>

<template>
  <span
    :role="name ? 'img' : undefined"
    :aria-label="name"
    :aria-hidden="name ? undefined : true"
    :title="name"
    class="block shrink-0 [image-rendering:pixelated]"
    :style="style"
  />
</template>

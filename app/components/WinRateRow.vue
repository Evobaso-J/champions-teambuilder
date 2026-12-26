<script setup lang="ts">
import { battleForme } from '~~/shared/dex'
import { field, tally } from '~~/shared/field'

/** One opponent of the field: its team, the games won and lost against it, and the rate. */
const props = defineProps<{ opponent: number, games: number, wins: number, ties?: number }>()
const counts = computed(() => tally(props))
const percent = computed(() => Math.round(100 * props.wins / props.games))
/** A win rate's cell, as the threats' grid: the worse, the darker, fixed in both themes, text at 4.5:1 on each. */
const heat = (p: number) => (p >= 60
  ? 'bg-green-100 text-green-950'
  : p >= 50
    ? 'bg-zinc-100 text-zinc-900'
    : p >= 40
      ? 'bg-red-200 text-red-950'
      : p >= 25 ? 'bg-red-400 text-zinc-950' : 'bg-red-800 text-white')
</script>

<template>
  <span class="grid grid-cols-[minmax(0,216px)_minmax(36px,1fr)_44px] items-center gap-2">
    <span class="flex min-w-0">
      <PokemonSprite
        v-for="m in field[opponent]!.members"
        :key="m.species"
        :species="battleForme(m.species, m.item)"
        :name="m.species"
        class="size-9 max-[379px]:size-7"
      />
    </span>
    <!-- One bar: won, tied, lost. The exact counts are in the row's name and on the opponent's screen. -->
    <span class="flex h-2.5 overflow-hidden rounded-full">
      <span
        class="game-won"
        :style="{ width: `${100 * counts.won / games}%` }"
      />
      <span
        class="bg-accented"
        :style="{ width: `${100 * counts.tied / games}%` }"
      />
      <span class="game-lost flex-1" />
    </span>
    <!-- The site's heatmap cell: coloured, and always with its number. -->
    <span
      class="flex h-9 items-center justify-center rounded text-sm font-bold tabular-nums ring-1 ring-inset ring-black/10"
      :class="heat(percent)"
    >{{ percent }}%</span>
  </span>
</template>

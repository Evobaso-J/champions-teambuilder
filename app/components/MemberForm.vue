<script setup lang="ts">
import { statsOf } from '~~/shared/analysis'
import { ABILITIES, ITEMS, MOVES, NATURES, SPECIES, SP_MAX, SP_TOTAL, STATS, emptyMember, legalAbilities, legalMoves } from '~~/shared/dex'
import type { Member } from '~~/shared/dex'

const props = defineProps<{ member: Member }>()
const { t } = useI18n()

// Edits go straight to the team, so the analysis behind the dialog follows every change.
const m = computed(() => props.member)
const used = computed(() => STATS.reduce((sum, s) => sum + m.value.sp[s], 0))
const stats = computed(() => statsOf(m.value))
const search = computed(() => ({ placeholder: t('form.search') }))
// Pickers offer only what this Pokémon can have; a Pokémon without data gets the full lists.
const moves = computed(() => {
  const known = legalMoves(m.value.species)
  return known.length ? known : MOVES
})
const abilities = computed(() => {
  const known = legalAbilities(m.value.species)
  return known.length ? known : ABILITIES
})

/** Moves are kept without holes: one picked in a later box goes after the last move there is. */
function setMove(slot: number, move?: string | null) {
  if (move) m.value.moves[Math.min(slot, m.value.moves.length)] = move
  else m.value.moves.splice(slot, 1)
}

function setSpecies(species: string) {
  m.value.species = species
  m.value.ability = emptyMember(species).ability
  // Moves the new Pokémon cannot learn would stay hidden in the pickers: drop them.
  const known = legalMoves(species)
  if (known.length) m.value.moves = m.value.moves.filter(move => known.includes(move))
}
</script>

<template>
  <div class="space-y-4">
    <UFormField :label="t('form.species')">
      <USelectMenu
        :model-value="m.species"
        :items="SPECIES"
        :search-input="search"
        virtualize
        class="w-full"
        @update:model-value="setSpecies"
      />
    </UFormField>

    <div class="grid grid-cols-2 gap-3">
      <UFormField :label="t('form.item')">
        <USelectMenu
          :model-value="m.item || undefined"
          :items="ITEMS"
          :search-input="search"
          virtualize
          clear
          class="w-full"
          @update:model-value="m.item = $event ?? ''"
        />
      </UFormField>
      <UFormField :label="t('form.ability')">
        <USelectMenu
          v-model="m.ability"
          :items="abilities"
          class="w-full"
        />
      </UFormField>
    </div>

    <UFormField :label="t('form.nature')">
      <USelectMenu
        v-model="m.nature"
        :items="NATURES"
        :search-input="search"
        class="w-full"
      />
    </UFormField>

    <fieldset class="space-y-2">
      <legend class="text-sm font-medium">
        {{ t('form.moves') }}
      </legend>
      <div class="grid grid-cols-2 gap-3">
        <USelectMenu
          v-for="i in 4"
          :key="i"
          :model-value="m.moves[i - 1]"
          :items="moves"
          :search-input="search"
          :aria-label="t('form.move', { n: i })"
          :placeholder="t('form.move', { n: i })"
          virtualize
          clear
          class="w-full"
          @update:model-value="setMove(i - 1, $event)"
        />
      </div>
    </fieldset>

    <fieldset class="space-y-2">
      <legend class="flex w-full items-baseline justify-between text-sm font-medium">
        {{ t('form.points') }}
        <span
          class="text-xs font-normal"
          :class="used > SP_TOTAL ? 'text-error' : 'text-muted'"
        >{{ t('form.used', { used, total: SP_TOTAL }) }}</span>
      </legend>
      <div class="grid grid-cols-3 gap-3">
        <UFormField
          v-for="s in STATS"
          :key="s"
          :label="t(`stat.${s}`)"
          :hint="String(stats[s])"
        >
          <UInputNumber
            v-model="m.sp[s]"
            :min="0"
            :max="SP_MAX"
            class="w-full"
          />
        </UFormField>
      </div>
    </fieldset>
  </div>
</template>

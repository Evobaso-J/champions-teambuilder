<script setup lang="ts">
import { ABILITIES, ITEMS, MOVES, SPECIES, battleForme, emptyMember, legalAbilities, legalMoves, typesOf } from '~~/shared/dex'
import type { Member } from '~~/shared/dex'

const props = defineProps<{ member: Member }>()
const { t } = useI18n()

// Edits go straight to the team, so the analysis behind the dialog follows every change.
const m = computed(() => props.member)
const forme = computed(() => battleForme(m.value.species, m.value.item))
/** One size for every picker: 44 px tall, like its options. */
const picker = { base: 'min-h-11', item: 'min-h-11' }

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
  <div class="space-y-5">
    <div class="flex items-center gap-3">
      <PokemonSprite
        :species="forme"
        class="size-10"
      />
      <div class="flex flex-wrap gap-1">
        <TypeBadge
          v-for="type in typesOf(forme)"
          :key="type"
          :type="type"
        />
      </div>
    </div>

    <UFormField :label="t('form.species')">
      <USelectMenu
        :model-value="m.species"
        :items="SPECIES"
        :search-input="search"
        :ui="picker"
        size="xl"
        virtualize
        class="w-full"
        @update:model-value="setSpecies"
      />
    </UFormField>

    <UFormField :label="t('form.item')">
      <USelectMenu
        :model-value="m.item || undefined"
        :items="ITEMS"
        :search-input="search"
        :ui="picker"
        size="xl"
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
        :ui="picker"
        size="xl"
        class="w-full"
      />
    </UFormField>

    <fieldset class="space-y-2">
      <legend class="text-sm font-medium">
        {{ t('form.moves') }}
      </legend>
      <USelectMenu
        v-for="i in 4"
        :key="i"
        :model-value="m.moves[i - 1]"
        :items="moves"
        :search-input="search"
        :aria-label="t('form.move', { n: i })"
        :placeholder="t('form.move', { n: i })"
        :ui="picker"
        size="xl"
        virtualize
        clear
        class="w-full"
        @update:model-value="setMove(i - 1, $event)"
      />
    </fieldset>

    <MemberSpread :member="m" />
  </div>
</template>

<script setup lang="ts">
import { statsOf } from '~~/shared/analysis'
import type { StatID } from '@smogon/calc'
import { toID } from '@smogon/calc'
import { ABILITIES, ITEMS, MOVES, NATURES, SPECIES, SP_MAX, SP_TOTAL, STATS, battleForme, emptyMember, gen, legalAbilities, legalMoves, typesOf } from '~~/shared/dex'
import type { Member } from '~~/shared/dex'

const props = defineProps<{ member: Member }>()
const { t } = useI18n()

// Edits go straight to the team, so the analysis behind the dialog follows every change.
const m = computed(() => props.member)
const used = computed(() => STATS.reduce((sum, s) => sum + m.value.sp[s], 0))
const stats = computed(() => statsOf(m.value))
const left = computed(() => SP_TOTAL - used.value)
const forme = computed(() => battleForme(m.value.species, m.value.item))
/** Every nature with what it raises and lowers, so the choice does not need to be known by heart. */
const natures = computed(() => NATURES.map((name) => {
  const { plus, minus } = gen.natures.get(toID(name)) ?? {}
  const effect = plus && minus && plus !== minus ? `+${t(`stat.${plus}`)} −${t(`stat.${minus}`)}` : t('form.neutral')
  return { label: `${name} (${effect})`, value: name }
}))
/** One size for every picker: 44 px tall, like its options. */
const picker = { base: 'min-h-11', item: 'min-h-11' }

/** Sets a stat's points within its cap and the points still to spend. */
function setPoints(stat: StatID, value: number) {
  const most = Math.min(SP_MAX, m.value.sp[stat] + Math.max(0, left.value))
  m.value.sp[stat] = Math.max(0, Math.min(most, Math.round(value) || 0))
}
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
      <PokemonSprite :species="forme" />
      <div class="flex flex-wrap gap-1">
        <TypeBadge
          v-for="type in typesOf(forme)"
          :key="type"
          :type="type"
        />
      </div>
    </div>

    <p class="text-sm text-muted">
      {{ t('form.legality') }}
    </p>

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

    <UFormField :label="t('form.nature')">
      <USelectMenu
        v-model="m.nature"
        :items="natures"
        value-key="value"
        :search-input="search"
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

    <fieldset class="space-y-1">
      <legend class="flex w-full items-center justify-between text-sm font-medium">
        {{ t('form.points') }}
        <UBadge
          :color="left < 0 ? 'error' : left === 0 ? 'neutral' : 'primary'"
          variant="subtle"
          aria-live="polite"
        >
          {{ left < 0 ? t('form.over', { n: -left }) : t('form.left', { n: left }) }}
        </UBadge>
      </legend>
      <div
        v-for="s in STATS"
        :key="s"
        class="grid grid-cols-[3.25rem_2.75rem_minmax(0,1fr)_2.75rem_1.75rem] items-center gap-2"
      >
        <span class="leading-tight">
          <span class="block text-xs text-muted">{{ t(`stat.${s}`) }}</span>
          <span class="block font-semibold tabular-nums">{{ stats[s] }}</span>
        </span>
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-minus"
          class="size-11 justify-center"
          :disabled="m.sp[s] <= 0"
          :aria-label="t('form.less', { stat: t(`stat.${s}`) })"
          @click="setPoints(s, m.sp[s] - 1)"
        />
        <USlider
          :model-value="m.sp[s]"
          :min="0"
          :max="SP_MAX"
          :aria-label="t('form.pointsOf', { stat: t(`stat.${s}`) })"
          class="py-4"
          :ui="{ thumb: 'size-7' }"
          @update:model-value="setPoints(s, Number($event))"
        />
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-plus"
          class="size-11 justify-center"
          :disabled="m.sp[s] >= SP_MAX || left <= 0"
          :aria-label="t('form.more', { stat: t(`stat.${s}`) })"
          @click="setPoints(s, m.sp[s] + 1)"
        />
        <span class="text-right text-sm tabular-nums">{{ m.sp[s] }}</span>
      </div>
    </fieldset>
  </div>
</template>

<script setup lang="ts">
import { battleForme } from '~~/shared/dex'
import { fasterThreats } from '~~/shared/problems'

const { t } = useI18n()
const team = useTeam()
const { speeds } = useAnalysis()
const trickRoom = ref(false)

const faster = computed(() => fasterThreats(speeds.value).length)
const threats = computed(() => speeds.value.filter(r => !r.mine).length)
/** Screen pixels per point of speed between two rows. */
const SCALE = 2
/** Gaps this wide or wider say how wide they are. */
const LABELLED = 10

const ladder = computed(() => (trickRoom.value ? [...speeds.value].reverse() : speeds.value).map((row, i, all) => {
  const member = row.mine ? team.value.find(m => m.species === row.name) : undefined
  return {
    ...row,
    forme: member ? battleForme(member.species, member.item) : row.name,
    gap: i ? Math.abs(all[i - 1]!.speed - row.speed) : 0,
    // A tie that matters: the same speed as a Pokémon of the other side.
    tie: all.some(o => o.speed === row.speed && o.mine !== row.mine),
  }
}))
</script>

<template>
  <div class="space-y-3">
    <ScreenHead
      :title="t('nav.speed')"
      :verdict="t('speed.verdict', faster)"
      :count="`${faster} / ${threats}`"
      :bad="faster > 0"
    />

    <!-- The whole row is the switch's label, so it is one 44 px target. -->
    <label class="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-accented px-3">
      <USwitch v-model="trickRoom" />
      <span class="flex-1 font-semibold">{{ t('speed.trickRoom') }}</span>
      <span class="text-xs text-toned">{{ t(trickRoom ? 'speed.on' : 'speed.off') }}</span>
    </label>

    <div
      aria-hidden="true"
      class="grid grid-cols-[minmax(0,0.85fr)_3rem_minmax(0,1.15fr)] gap-1.5 text-xs font-semibold"
    >
      <span class="text-right text-toned">{{ t('speed.threats') }}</span>
      <span class="col-start-3 text-primary">{{ t('speed.mine') }}</span>
    </div>
    <p class="text-center text-xs text-toned">
      {{ t(trickRoom ? 'speed.firstTrickRoom' : 'speed.first') }}
    </p>
    <div class="relative">
      <!-- The rail behind the speeds, on the same columns as the rows. -->
      <div
        aria-hidden="true"
        class="absolute inset-0 grid grid-cols-[minmax(0,0.85fr)_3rem_minmax(0,1.15fr)] gap-1.5"
      >
        <span class="col-start-2 mx-auto w-0.5 bg-accented" />
      </div>
      <ol class="relative">
        <li
          v-for="row in ladder"
          :key="`${row.mine}${row.name}`"
        >
          <div
            aria-hidden="true"
            class="flex items-center justify-center"
            :style="{ height: `${row.gap * SCALE}px` }"
          >
            <span
              v-if="row.gap >= LABELLED"
              class="bg-default px-1.5 text-[10px] leading-[14px] tabular-nums text-muted"
            >{{ t('speed.gap', { n: row.gap }) }}</span>
          </div>
          <div class="grid h-7 grid-cols-[minmax(0,0.85fr)_3rem_minmax(0,1.15fr)] items-center gap-1.5 text-[13px]">
            <span
              v-if="!row.mine"
              class="flex min-w-0 items-center justify-end gap-1.5 text-toned"
            >
              <span
                v-if="row.tie"
                class="text-[11px]"
              >{{ t('speed.tie') }}</span>
              <span class="truncate">{{ row.name }}</span>
              <PokemonSprite
                :species="row.forme"
                class="size-6"
              />
            </span>
            <span
              class="col-start-2 flex h-6 items-center justify-center rounded-full border font-bold tabular-nums"
              :class="row.mine ? 'border-inverted bg-inverted text-inverted' : 'border-accented bg-default'"
            >{{ row.speed }}</span>
            <span
              v-if="row.mine"
              class="flex min-w-0 items-center gap-1.5"
            >
              <PokemonSprite
                :species="row.forme"
                class="size-6"
              />
              <span class="flex min-w-0 items-baseline gap-1.5 rounded-md bg-primary px-2 py-0.5 font-semibold text-inverted">
                <span class="truncate">{{ row.name }}</span>
                <!-- The column says whose it is; a screen reader has no column. -->
                <span class="sr-only">{{ t('speed.yours') }}</span>
                <span
                  v-if="row.tie"
                  class="whitespace-nowrap text-[10px] font-medium"
                >{{ t('speed.tie') }}</span>
              </span>
            </span>
          </div>
        </li>
      </ol>
    </div>
    <p class="text-center text-xs text-toned">
      {{ t('speed.last') }}
    </p>
    <HowToRead>
      <p>{{ t('speed.intro') }}</p>
    </HowToRead>
  </div>
</template>

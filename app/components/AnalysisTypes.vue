<script setup lang="ts">
import { battleForme } from '~~/shared/dex'
import { exposedTypes } from '~~/shared/problems'

const { t } = useI18n()
const team = useTeam()
const { chart } = useAnalysis()
const all = ref(false)

/** Label and colours of a cell, by how much damage the member takes. Each pair keeps its text at 4.5:1. */
const CELL: Record<number, { text: string, tone: string, legend?: string }> = {
  4: { text: '4×', tone: 'bg-red-800 text-white', legend: 'x4' },
  2: { text: '2×', tone: 'bg-red-300 text-red-900', legend: 'x2' },
  1: { text: '1×', tone: 'bg-elevated' },
  0.5: { text: '½', tone: 'bg-green-100 text-green-800', legend: 'half' },
  0.25: { text: '¼', tone: 'bg-green-300 text-green-900', legend: 'quarter' },
  0: { text: '0', tone: 'bg-zinc-700 text-white', legend: 'immune' },
}
const LEGEND = [4, 2, 0.5, 0.25, 0].map(x => CELL[x]!)

const exposed = computed(() => exposedTypes(chart.value))
const even = computed(() => chart.value.filter(r => r.weak === r.resist).sort((a, b) => b.weak - a.weak))
// The closest to trouble first.
const safe = computed(() => chart.value.filter(r => r.weak < r.resist).sort((a, b) => (b.weak - b.resist) - (a.weak - a.resist) || b.weak - a.weak))
const groups = computed(() => [
  { id: 'exposed', rows: exposed.value },
  { id: 'even', rows: even.value },
  ...(all.value ? [{ id: 'safe', rows: safe.value }] : []),
].filter(g => g.rows.length))
</script>

<template>
  <div class="space-y-3">
    <ScreenHead
      :title="t('nav.types')"
      :verdict="exposed.length ? t('types.verdict', { types: listText(exposed.map(r => r.type)) }) : t('types.verdictNone')"
      :count="`${exposed.length} / ${chart.length}`"
      :bad="exposed.length > 0"
    />

    <table
      aria-describedby="types-intro"
      class="-mx-[3px] w-[calc(100%+6px)] max-w-none table-fixed border-separate border-spacing-[3px] text-center">
      <colgroup>
        <col class="w-16">
        <col
          v-for="(m, i) in team"
          :key="i"
        >
        <col class="w-[34px]">
        <col class="w-[34px]">
      </colgroup>
      <thead>
        <tr class="align-bottom text-[10px] leading-3 text-muted">
          <th
            scope="col"
            class="text-left font-medium"
          >
            {{ t('types.type') }}
          </th>
          <th
            v-for="(m, i) in team"
            :key="i"
            scope="col"
            :title="m.species"
          >
            <PokemonSprite
              :species="battleForme(m.species, m.item)"
              class="mx-auto size-7"
            />
            <span class="sr-only">{{ m.species }}</span>
          </th>
          <th
            scope="col"
            class="font-medium"
          >
            {{ t('types.weak') }}
          </th>
          <th
            scope="col"
            class="font-medium"
          >
            {{ t('types.resist') }}
          </th>
        </tr>
      </thead>
      <tbody
        v-for="group in groups"
        :key="group.id"
      >
        <tr>
          <th
            :colspan="team.length + 3"
            scope="rowgroup"
            class="pt-1.5 text-left text-xs font-semibold"
            :class="group.id === 'exposed' ? 'text-error' : 'text-toned'"
          >
            {{ t(`types.${group.id}`, { n: group.rows.length }) }}
          </th>
        </tr>
        <tr
          v-for="row in group.rows"
          :key="row.type"
        >
          <th scope="row">
            <TypeBadge
              :type="row.type"
              class="h-7 w-full"
            />
          </th>
          <td
            v-for="(x, i) in row.mults"
            :key="i"
            class="h-7 rounded text-xs font-bold"
            :class="CELL[x]?.tone"
          >
            <span :class="{ 'sr-only': x === 1 }">{{ CELL[x]?.text ?? `${x}×` }}</span>
          </td>
          <td
            class="text-[13px] tabular-nums"
            :class="row.weak > row.resist ? 'font-bold text-error' : 'text-toned'"
          >
            {{ row.weak }}
          </td>
          <td class="text-[13px] tabular-nums text-toned">
            {{ row.resist }}
          </td>
        </tr>
      </tbody>
    </table>

    <UButton
      block
      color="neutral"
      variant="outline"
      class="min-h-11"
      :aria-expanded="all"
      @click="all = !all"
    >
      {{ all ? t('types.hide', { n: safe.length }) : t('types.showAll', { n: chart.length }) }}
    </UButton>

    <ul
      :aria-label="t('types.legend')"
      class="flex flex-wrap gap-x-3 gap-y-1.5 text-xs text-toned"
    >
      <li
        v-for="cell in LEGEND"
        :key="cell.text"
        class="flex items-center gap-1.5"
      >
        <span
          class="flex h-5 w-6 items-center justify-center rounded text-[11px] font-bold"
          :class="cell.tone"
        >{{ cell.text }}</span>
        {{ t(`types.${cell.legend}`) }}
      </li>
    </ul>
    <p
      id="types-intro"
      class="text-xs text-muted"
    >
      {{ t('types.intro') }}
    </p>
  </div>
</template>

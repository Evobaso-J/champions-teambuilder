<script setup lang="ts">
const { t } = useI18n()
const team = useTeam()
const { chart } = useAnalysis()

const label = (x: number) => (x === 1 ? '' : x === 0.5 ? '½' : x === 0.25 ? '¼' : String(x))
const tone = (x: number) => (x > 1 ? 'bg-error/15 text-error font-semibold' : x < 1 ? 'bg-success/15 text-success' : '')
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted">
      {{ t('types.intro') }}
    </p>
    <div class="overflow-x-auto">
      <table class="w-full text-center text-sm">
        <thead>
          <tr class="text-xs text-muted">
            <th
              scope="col"
              class="py-1 text-left font-medium"
            >
              {{ t('types.type') }}
            </th>
            <th
              v-for="(m, i) in team"
              :key="i"
              scope="col"
              class="px-1 font-medium"
              :title="m.species"
            >
              <abbr
                :title="m.species"
                class="no-underline"
              >{{ m.species.slice(0, 4) }}</abbr>
            </th>
            <th
              scope="col"
              class="px-1 font-medium"
            >
              {{ t('types.weak') }}
            </th>
            <th
              scope="col"
              class="px-1 font-medium"
            >
              {{ t('types.resist') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in chart"
            :key="row.type"
            class="border-t border-default"
          >
            <th
              scope="row"
              class="py-1 text-left"
            >
              <TypeBadge :type="row.type" />
            </th>
            <td
              v-for="(x, i) in row.mults"
              :key="i"
              :class="tone(x)"
            >
              {{ label(x) }}
            </td>
            <td :class="row.weak >= 3 ? 'font-bold text-error' : ''">
              {{ row.weak }}
            </td>
            <td>{{ row.resist }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

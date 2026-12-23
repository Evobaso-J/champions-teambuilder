<script setup lang="ts">
import type { Hit } from '~~/shared/analysis'
import { battleForme } from '~~/shared/dex'
import { THREATS } from '~~/shared/advice'
import { SOLID, unanswered, withKo } from '~~/shared/problems'

const { t } = useI18n()
const team = useTeam()
const { matchups } = useAnalysis()

const weak = computed(() => unanswered(matchups.value).length)
const ko = computed(() => withKo(matchups.value).length)
/** Threats with either problem: the count the badge shows. */
const flagged = computed(() => new Set([...unanswered(matchups.value), ...withKo(matchups.value)]).size)

const sort = ref<'usage' | 'danger'>('usage')
const rows = computed(() => (sort.value === 'usage'
  ? matchups.value
  // Most knockouts first, then the weakest answer of ours.
  : [...matchups.value].sort((a, b) => b.kos.length - a.kos.length || (a.answer?.max ?? 0) - (b.answer?.max ?? 0))))
/** The threat whose detail is open under its row. */
const open = ref('')

const sure = (hit: Hit | null) => !!hit && hit.min >= 100
/** A cell's colour: the harder the hit, the darker. Text stays at 4.5:1 on every shade. */
function heat(hit: Hit | null) {
  if (!hit) return {}
  if (sure(hit)) return { backgroundColor: '#991b1b', color: '#fff' }
  // Red over white, at most 70% so dark text stays readable.
  const alpha = Math.min(hit.max, 100) / 100 * 0.7
  const mix = (c: number) => Math.round(255 - (255 - c) * alpha)
  return { backgroundColor: `rgb(${mix(220)},${mix(38)},${mix(38)})`, color: '#18181b' }
}
const SCALE = [0, 25, 50, 75, 100].map(max => ({ max, style: heat({ attacker: '', defender: '', move: '', min: 0, max }) }))
const answerTone = (hit: Hit | null) => ((hit?.max ?? 0) < SOLID ? 'text-error' : sure(hit) ? 'text-success' : '')
</script>

<template>
  <div class="space-y-3">
    <ScreenHead
      :title="t('nav.threats')"
      :verdict="t('threats.verdict', { ko, weak })"
      :count="`${flagged} / ${matchups.length}`"
      :bad="flagged > 0"
    />

    <div
      role="group"
      :aria-label="t('threats.sort')"
      class="flex overflow-hidden rounded-lg border border-accented"
    >
      <button
        v-for="mode in (['usage', 'danger'] as const)"
        :key="mode"
        type="button"
        class="min-h-11 flex-1 -outline-offset-2"
        :class="sort === mode ? 'bg-inverted font-semibold text-inverted' : 'font-medium'"
        :aria-pressed="sort === mode"
        @click="sort = mode"
      >
        {{ t(mode === 'usage' ? 'threats.sortUsage' : 'threats.sortDanger') }}
      </button>
    </div>

    <table
      aria-describedby="threats-legend"
      class="-mx-[3px] w-[calc(100%+6px)] max-w-none table-fixed border-separate border-spacing-x-[3px] border-spacing-y-0 text-center">
      <colgroup>
        <col class="w-12">
        <col>
        <col
          v-for="(m, i) in team"
          :key="i"
          class="w-[30px]"
        >
      </colgroup>
      <thead>
        <tr class="align-bottom text-[10px] leading-3 text-muted">
          <th
            scope="col"
            class="text-left font-medium"
          >
            {{ t('threats.outcome') }}
          </th>
          <th
            scope="col"
            class="text-left font-medium"
          >
            {{ t('threats.threat') }}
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
        </tr>
      </thead>
      <tbody>
        <template
          v-for="row in rows"
          :key="row.threat.name"
        >
          <!-- The button in the name cell opens the row for keyboards; a tap anywhere on the row does the same. -->
          <tr
            class="cursor-pointer"
            @click="open = open === row.threat.name ? '' : row.threat.name"
          >
            <td>
              <UBadge
                v-if="(row.answer?.max ?? 0) < SOLID"
                color="error"
                class="w-full justify-center px-0 text-[11px] font-bold"
              >
                {{ t('threats.weak') }}
              </UBadge>
              <UBadge
                v-else
                :color="row.kos.length >= 3 ? 'error' : row.kos.length ? 'warning' : 'success'"
                variant="subtle"
                class="w-full justify-center px-0 text-[11px] font-bold"
              >
                {{ row.kos.length ? t('threats.koCount', { n: row.kos.length }) : t('threats.ok') }}
              </UBadge>
            </td>
            <th
              scope="row"
              class="font-semibold"
            >
              <button
                type="button"
                class="flex min-h-11 w-full items-center gap-1 text-left"
                :aria-expanded="open === row.threat.name"
              >
                <PokemonSprite
                  :species="battleForme(row.threat.name, row.threat.items[0]?.name ?? '')"
                  class="size-6 max-[379px]:hidden"
                />
                <span class="min-w-0 break-words text-xs leading-[14px]">{{ row.threat.name }}</span>
              </button>
            </th>
            <td
              v-for="(hit, i) in row.incoming"
              :key="i"
              class="py-[1.5px]"
            >
              <span
                class="flex h-[38px] flex-col items-center justify-center rounded text-[11px] font-bold leading-[13px] tabular-nums ring-1 ring-inset ring-black/10"
                :style="heat(hit)"
              >
                <template v-if="hit">
                  <span v-if="sure(hit)">{{ t('threats.ko') }}</span>
                  <span>{{ hit.max }}<span class="sr-only">%</span></span>
                </template>
                <template v-else>–</template>
              </span>
            </td>
          </tr>
          <tr v-if="open === row.threat.name">
            <td
              :colspan="team.length + 2"
              class="pb-1.5 text-left"
            >
              <div class="space-y-2 rounded-lg border border-inverted bg-elevated p-3 text-[13px] leading-[18px]">
                <dl class="space-y-2">
                  <div>
                    <dt class="text-xs text-muted">
                      {{ t('threats.answer') }} ({{ t('threats.answerHint') }})
                    </dt>
                    <dd v-if="row.answer">
                      {{ t('threats.hit', { ...row.answer }) }}
                      <strong
                        class="whitespace-nowrap"
                        :class="answerTone(row.answer)"
                      >{{ rangeText(row.answer) }}</strong>
                      <span
                        v-if="row.answer.max < SOLID || sure(row.answer)"
                        class="text-toned"
                      > {{ t(sure(row.answer) ? 'threats.oneShot' : 'threats.noAnswer') }}</span>
                    </dd>
                    <dd v-else>
                      {{ t('threats.none') }} <span class="text-toned">{{ t('threats.noAnswer') }}</span>
                    </dd>
                  </div>
                  <div>
                    <dt class="text-xs text-muted">
                      {{ t('threats.danger') }} ({{ t('threats.dangerHint') }})
                    </dt>
                    <dd v-if="row.danger">
                      {{ t('threats.hit', { ...row.danger }) }}
                      <strong
                        class="whitespace-nowrap"
                        :class="row.danger.max >= 100 ? 'text-error' : ''"
                      >{{ rangeText(row.danger) }}</strong>
                    </dd>
                    <dd v-else>
                      {{ t('threats.none') }}
                    </dd>
                  </div>
                  <div>
                    <dt class="text-xs text-muted">
                      {{ t('threats.set') }}
                    </dt>
                    <dd>{{ [row.threat.items[0]?.name, ...row.threat.moves.slice(0, 4).map(x => x.name)].filter(Boolean).join(' · ') }}</dd>
                    <dd class="mt-0.5 text-toned">
                      {{ t('threats.build', { nature: row.threat.nature, spread: spreadText(row.threat.spread, s => t(`stat.${s}`)), share: row.threat.spreadShare }) }}
                    </dd>
                    <dd class="mt-0.5 text-toned">
                      {{ t('threats.usage', { pct: row.threat.usage, win: row.threat.winRate }) }}
                    </dd>
                  </div>
                </dl>
                <table class="w-full table-fixed">
                  <thead>
                    <tr class="text-xs text-muted">
                      <th
                        scope="col"
                        class="pb-0.5 font-normal"
                      >
                        {{ t('threats.perMember') }}
                      </th>
                      <th
                        scope="col"
                        class="pb-0.5 pl-2 font-normal"
                      >
                        {{ t('threats.takes') }}
                      </th>
                      <th
                        scope="col"
                        class="pb-0.5 pl-2 font-normal"
                      >
                        {{ t('threats.deals') }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(m, i) in team"
                      :key="i"
                      class="border-t border-default"
                    >
                      <th
                        scope="row"
                        class="py-1"
                      >
                        <span class="flex min-w-0 items-center gap-1">
                          <PokemonSprite
                            :species="battleForme(m.species, m.item)"
                            class="size-5"
                          />
                          <span class="truncate text-xs font-semibold">{{ m.species }}</span>
                        </span>
                      </th>
                      <td class="py-1 pl-2">
                        <template v-if="row.incoming[i]">
                          <span class="block truncate text-[11px] leading-[14px] text-toned">{{ row.incoming[i]!.move }}</span>
                          <strong
                            class="whitespace-nowrap tabular-nums"
                            :class="sure(row.incoming[i]!) ? 'text-error' : ''"
                          >{{ rangeText(row.incoming[i]!) }}{{ sure(row.incoming[i]!) ? ` ${t('threats.ko')}` : '' }}</strong>
                        </template>
                        <template v-else>
                          –
                        </template>
                      </td>
                      <td class="py-1 pl-2">
                        <template v-if="row.outgoing[i]">
                          <span class="block truncate text-[11px] leading-[14px] text-toned">{{ row.outgoing[i]!.move }}</span>
                          <strong
                            class="whitespace-nowrap tabular-nums"
                            :class="answerTone(row.outgoing[i]!)"
                          >{{ rangeText(row.outgoing[i]!) }}</strong>
                        </template>
                        <template v-else>
                          –
                        </template>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>

    <div class="space-y-1.5 text-xs text-toned">
      <div
        aria-hidden="true"
        class="flex items-center gap-[3px]"
      >
        <span
          v-for="step in SCALE"
          :key="step.max"
          class="flex h-[22px] w-8 items-center justify-center rounded text-[11px] font-bold tabular-nums ring-1 ring-inset ring-black/10"
          :style="step.style"
        >{{ step.max }}</span>
        <span class="ml-1.5 flex h-[22px] w-8 items-center justify-center rounded bg-[#991b1b] text-[11px] font-bold text-white">{{ t('threats.ko') }}</span>
      </div>
      <p id="threats-legend">
        {{ t('threats.legend') }}
      </p>
    </div>
    <p class="text-xs text-muted">
      {{ t('threats.intro', { n: THREATS }) }}
    </p>
  </div>
</template>

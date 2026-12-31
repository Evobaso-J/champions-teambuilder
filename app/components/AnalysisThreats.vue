<script setup lang="ts">
import { matchups as matchupsOf } from '~~/shared/analysis'
import type { Hit, Matchup } from '~~/shared/analysis'
import { STATS, battleForme, meta } from '~~/shared/dex'
import type { Member } from '~~/shared/dex'
import { THREATS } from '~~/shared/advice'
import { SOLID, unanswered, withKo } from '~~/shared/problems'

const { t } = useI18n()
const team = useTeam()
const { matchups: saved } = useAnalysis()

type Spread = Pick<Member, 'nature' | 'sp'>
const same = (m: Spread, to: Spread) => m.nature === to.nature && STATS.every(s => m.sp[s] === to.sp[s])
/** The member whose spread is being tried, in the detail of the open threat. */
const tuning = ref(-1)
/** Spreads being tried, by the member's place: they are the team's only once saved. */
const drafts = ref<(Member | undefined)[]>([])
// A draft is a copy of its member: another Pokémon, item or ability in that place leaves nothing to try on.
watch(() => team.value.map(m => m.species + m.item + m.ability).join(), () => {
  drafts.value = []
  tuning.value = -1
})
function tune(i: number) {
  tuning.value = tuning.value === i ? -1 : i
  drafts.value[i] ??= JSON.parse(JSON.stringify(team.value[i]))
}
const changed = (i: number) => !!drafts.value[i] && !same(drafts.value[i]!, team.value[i]!)
/** The team with the spreads being tried, and its hits: what this screen shows. */
const tried = computed(() => team.value.map((m, i) => (changed(i) ? { ...m, nature: drafts.value[i]!.nature, sp: drafts.value[i]!.sp } : m)))
const matchups = computed(() => (team.value.some((_, i) => changed(i))
  ? matchupsOf(tried.value, saved.value.map(row => row.threat))
  : saved.value))
const savedRows = computed(() => new Map(saved.value.map(row => [row.threat.name, row])))
function apply(i: number, to: Spread) {
  Object.assign(drafts.value[i]!, { nature: to.nature, sp: { ...to.sp } })
}
function save(i: number) {
  Object.assign(team.value[i]!, { nature: drafts.value[i]!.nature, sp: { ...drafts.value[i]!.sp } })
}

const weak = computed(() => unanswered(matchups.value).length)
const ko = computed(() => withKo(matchups.value).length)
/** Threats with either problem: the count the badge shows. */
const flagged = computed(() => new Set([...unanswered(matchups.value), ...withKo(matchups.value)]).size)

/** What the grid shows: what each member takes from a threat, or what it deals to it. */
const side = ref<'incoming' | 'outgoing'>('incoming')
const dealt = computed(() => side.value === 'outgoing')
/** Members that surely knock the threat out in one blow. */
const ours = (row: Matchup) => row.outgoing.filter(sure).length

const sort = ref<'usage' | 'danger'>('usage')
const rows = computed(() => (sort.value === 'usage'
  ? matchups.value
  // Most knockouts first, then the weakest answer of ours.
  : [...matchups.value].sort((a, b) => b.kos.length - a.kos.length || (a.answer?.max ?? 0) - (b.answer?.max ?? 0))))
/** The threat whose detail is open under its row. */
const open = ref('')

const SCALE = computed(() => [0, 25, 50, 75, 100].map(max => ({ max, style: heat({ attacker: '', defender: '', move: '', min: 0, max }, dealt.value) })))
/** For each member, the nature and points its Pokémon most often has, when the meta knows it. */
const usual = computed(() => team.value.map((m) => {
  const known = meta.pokemon.find(p => p.name === m.species)
  return known && { nature: known.nature, sp: known.spread }
}))
/** The same hits, with every member on its most used spread: read only once a detail is open. */
const usualRows = computed(() => new Map(matchupsOf(
  team.value.map((m, i) => ({ ...m, ...usual.value[i] })),
  matchups.value.map(row => row.threat),
).map(row => [row.threat.name, row])))
/** The hit the member's most used spread would take or deal, when the member has another one. */
function usually(row: Matchup, side: 'incoming' | 'outgoing', i: number) {
  const to = usual.value[i]
  if (!to || same(tried.value[i]!, to)) return ''
  const hit = usualRows.value.get(row.threat.name)?.[side][i]
  return hit ? t('threats.usual', { range: rangeText(hit) }) : ''
}
/** The hit of the saved spread, when the one being tried changes it. */
function was(row: Matchup, side: 'incoming' | 'outgoing', i: number) {
  const old = savedRows.value.get(row.threat.name)?.[side][i]
  const now = row[side][i]
  return old && now && (old.min !== now.min || old.max !== now.max) ? t('threats.was', { range: rangeText(old) }) : ''
}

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
      :aria-label="t('threats.side')"
      class="flex overflow-hidden rounded-lg border border-accented"
    >
      <button
        v-for="to in (['incoming', 'outgoing'] as const)"
        :key="to"
        type="button"
        class="min-h-11 flex-1 -outline-offset-2"
        :class="side === to ? 'bg-inverted font-semibold text-inverted' : 'font-medium'"
        :aria-pressed="side === to"
        @click="side = to"
      >
        {{ t(`threats.${to}`) }}
      </button>
    </div>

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

    <table class="-mx-[3px] w-[calc(100%+6px)] max-w-none table-fixed border-separate border-spacing-x-[3px] border-spacing-y-0 text-center">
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
                v-else-if="dealt"
                :color="ours(row) ? 'success' : 'neutral'"
                variant="subtle"
                class="w-full justify-center px-0 text-[11px] font-bold"
              >
                {{ t('threats.koCount', { n: ours(row) }) }}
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
                <span class="min-w-0 break-words text-xs leading-[14px]">
                  {{ row.threat.name }}
                  <ThreatSet
                    :nature="row.threat.nature"
                    :sp="row.threat.spread"
                  />
                </span>
              </button>
            </th>
            <td
              v-for="(hit, i) in row[side]"
              :key="i"
              class="py-[1.5px]"
            >
              <ThreatCell
                :hit="hit"
                :dealt="dealt"
              />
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
                    <dd class="mt-0.5">
                      <ThreatSpread :threat="row.threat" />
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
                    <template
                      v-for="(m, i) in team"
                      :key="i"
                    >
                    <tr class="border-t border-default">
                      <th
                        scope="row"
                        class="py-1"
                      >
                        <button
                          type="button"
                          class="flex min-h-11 w-full min-w-0 items-center gap-1 text-left"
                          :aria-expanded="tuning === i"
                          :aria-label="t('threats.tune', { name: m.species })"
                          @click="tune(i)"
                        >
                          <PokemonSprite
                            :species="battleForme(m.species, m.item)"
                            class="size-5"
                          />
                          <span class="truncate text-xs font-semibold">{{ m.species }}</span>
                          <UIcon
                            name="i-lucide-sliders-horizontal"
                            class="size-3.5 shrink-0"
                            :class="changed(i) ? 'text-primary' : 'text-muted'"
                          />
                        </button>
                      </th>
                      <td class="py-1 pl-2">
                        <template v-if="row.incoming[i]">
                          <span class="block truncate text-[11px] leading-[14px] text-toned">{{ row.incoming[i]!.move }}</span>
                          <strong
                            class="whitespace-nowrap tabular-nums"
                            :class="sure(row.incoming[i]!) ? 'text-error' : ''"
                          >{{ rangeText(row.incoming[i]!) }}{{ sure(row.incoming[i]!) ? ` ${t('threats.ko')}` : '' }}</strong>
                          <span class="block text-[11px] leading-[14px] text-toned">{{ was(row, 'incoming', i) }}</span>
                          <span class="block text-[11px] leading-[14px] text-toned">{{ usually(row, 'incoming', i) }}</span>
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
                          <span class="block text-[11px] leading-[14px] text-toned">{{ was(row, 'outgoing', i) }}</span>
                          <span class="block text-[11px] leading-[14px] text-toned">{{ usually(row, 'outgoing', i) }}</span>
                        </template>
                        <template v-else>
                          –
                        </template>
                      </td>
                    </tr>
                    <tr v-if="tuning === i && drafts[i]">
                      <td
                        colspan="3"
                        class="space-y-3 pb-3 pt-1"
                      >
                        <MemberSpread :member="drafts[i]!" />
                        <UButton
                          v-if="usual[i] && !same(drafts[i]!, usual[i]!)"
                          color="neutral"
                          variant="subtle"
                          icon="i-lucide-users"
                          block
                          class="min-h-11 text-left"
                          @click="apply(i, usual[i]!)"
                        >
                          {{ t('threats.useUsual', { nature: usual[i]!.nature, spread: spreadText(usual[i]!.sp, s => t(`stat.${s}`)) }) }}
                        </UButton>
                        <div
                          v-if="changed(i)"
                          class="grid grid-cols-2 gap-2"
                        >
                          <UButton
                            color="neutral"
                            variant="subtle"
                            icon="i-lucide-undo-2"
                            block
                            class="min-h-11"
                            @click="apply(i, m)"
                          >
                            {{ t('threats.discard') }}
                          </UButton>
                          <UButton
                            icon="i-lucide-check"
                            block
                            class="min-h-11"
                            @click="save(i)"
                          >
                            {{ t('threats.save') }}
                          </UButton>
                        </div>
                        <p
                          v-else
                          class="text-xs text-toned"
                        >
                          {{ t('threats.saved') }}
                        </p>
                      </td>
                    </tr>
                    </template>
                  </tbody>
                </table>
              </div>
            </td>
          </tr>
        </template>
      </tbody>
    </table>

    <!-- The key of the grid's colours stays on show; what a cell measures is in the help below. -->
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
      <span
class="ml-1.5 flex h-[22px] w-8 items-center justify-center rounded text-[11px] font-bold"
        :style="heat({ attacker: '', defender: '', move: '', min: 100, max: 100 }, dealt)"
      >{{ t('threats.ko') }}</span>
    </div>
    <HowToRead>
      <p>{{ t(dealt ? 'threats.legendDealt' : 'threats.legend') }}</p>
      <p>{{ t('threats.intro', { n: THREATS }) }}</p>
      <p>{{ t('threats.tuneHint') }}</p>
    </HowToRead>
  </div>
</template>

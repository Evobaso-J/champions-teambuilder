<script setup lang="ts">
import { battleForme, illegalMoves } from '~~/shared/dex'
import { SOLID, exposedTypes, unanswered } from '~~/shared/problems'

const { t } = useI18n()
const team = useTeam()
const { go } = useScreen()
const { state, start } = useSimulation()
const { done, ready, need, waiting, idle, progress, percent, error, target } = useWinRate()
const { matchups, chart, speeds } = useAnalysis()
const { editing, managing, advising, kos, costly, list, counts } = useReport()

/** The problem whose evidence is open, by its kind: the first one until the reader picks. */
const picked = ref<string>()
const open = computed(() => picked.value ?? list.value[0]?.kind)
/** Rows of evidence a card shows: the rest is one tap away, in the full analysis. */
const SLICE = 4

const total = computed(() => matchups.value.length)
const formes = computed(() => team.value.map(m => battleForme(m.species, m.item)))
/** The threats with a sure knockout, those with most first; and those the team's best hit leaves above half HP. */
const koRows = computed(() => [...matchups.value].filter(m => m.kos.length).sort((a, b) => b.kos.length - a.kos.length))
const weakRows = computed(() => unanswered(matchups.value))
/** Members with a move they cannot learn: marked on their sprite. */
const illegal = computed(() => team.value.map(m => illegalMoves(m).length > 0))
/** Green only once every analysis has spoken: the win rate is one of them. */
const clear = computed(() => !list.value.length && done.value)
const tone = computed(() => (list.value.length ? 'error' : clear.value ? 'success' : 'neutral'))
const TONE = {
  error: { box: 'border-error/30 bg-error/10', line: 'border-error/30', count: 'text-error' },
  success: { box: 'border-success/30 bg-success/10', line: 'border-success/30', count: 'text-success' },
  neutral: { box: 'border-default bg-elevated/50', line: 'border-default', count: '' },
}
const exposedRows = computed(() => exposedTypes(chart.value))
/** The opponents the team wins least against. */
const worst = computed(() => state.value.opponents
  .map((o, opponent) => ({ opponent, games: o.games, wins: o.wins, ties: o.ties }))
  .filter(o => o.games > 0)
  .sort((a, b) => a.wins / a.games - b.wins / b.games)
  .slice(0, 3))
const fastest = computed(() => speeds.value[0]?.speed ?? 1)
/** The line under the sprites: the member most threats knock out. */
const exposed = computed(() => {
  const count = Math.max(0, ...kos.value)
  return count ? { name: team.value[kos.value.indexOf(count)]!.species, forme: formes.value[kos.value.indexOf(count)]!, count } : undefined
})
const ICONS = { threats: 'i-lucide-shield', winrate: 'i-lucide-percent', types: 'i-lucide-droplet', roles: 'i-lucide-list-checks', speed: 'i-lucide-zap' }
</script>

<template>
  <div class="space-y-3">
    <!-- The team in one row: a tap on a Pokémon edits it. -->
    <div class="flex gap-0.5 min-[380px]:gap-1.5">
      <button
        v-for="(m, i) in team"
        :key="i"
        type="button"
        class="relative flex h-12 min-w-11 flex-1 items-center justify-center rounded-lg border border-default hover:bg-elevated"
        :aria-label="[t('team.edit', { name: m.species }), kos[i] ? t('team.ko', { n: kos[i], total }) : '', illegal[i] ? t('team.warning') : ''].filter(Boolean).join(', ')"
        :title="m.species"
        @click="editing = i"
      >
        <PokemonSprite
          :species="formes[i]!"
          class="size-9"
        />
        <span
          v-if="kos[i]"
          aria-hidden="true"
          class="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-error px-1 text-[11px] font-bold leading-none text-inverted tabular-nums"
        >{{ kos[i] }}</span>
        <UIcon
          v-if="illegal[i]"
          name="i-lucide-triangle-alert"
          class="absolute bottom-0.5 left-0.5 size-4 text-error"
        />
      </button>
      <button
        type="button"
        class="flex h-12 min-w-11 flex-1 flex-col items-center justify-center rounded-lg border border-default text-[11px] font-medium leading-[14px] hover:bg-elevated"
        @click="managing = true"
      >
        <UIcon
          name="i-lucide-pencil"
          class="size-[18px]"
        />
        {{ t('nav.team') }}
      </button>
    </div>

    <!-- The verdict: how many problems, and the win rate once its games are played. -->
    <section
      class="flex overflow-hidden rounded-lg border"
      :class="TONE[tone].box"
    >
      <h2
        class="flex w-[40%] shrink-0 flex-wrap items-baseline content-center gap-x-1.5 p-3 font-semibold"
        aria-live="polite"
      >
        <span
          class="text-[40px] font-bold leading-none tracking-tight tabular-nums"
          :class="TONE[tone].count"
        >{{ list.length }}</span>
        {{ t('problems.count', list.length) }}
      </h2>
      <button
        type="button"
        class="min-w-0 flex-1 space-y-1 border-l p-3 text-left -outline-offset-2"
        :class="TONE[tone].line"
        @click="idle ? start() : go('winrate')"
      >
        <span class="block text-xs text-toned">{{ t('nav.winrate') }}</span>
        <template v-if="done">
          <span class="flex items-baseline gap-2">
            <span class="text-[32px] font-bold leading-none tracking-tight tabular-nums">{{ percent }}%</span>
            <span class="text-[13px] tabular-nums text-toned">± {{ error }}</span>
          </span>
          <WinRateBar />
          <span class="block text-xs tabular-nums text-toned">{{ t('winrate.played', { n: gamesText(state.games) }) }} · {{ t('winrate.target', { target }) }}</span>
        </template>
        <span
          v-else-if="!ready"
          class="block text-[13px] leading-[18px] text-warning"
        >{{ t(need) }}</span>
        <template v-else-if="waiting">
          <UProgress
            :model-value="state.games"
            :max="state.total || RUN_GAMES"
            size="sm"
            class="py-1.5"
            :aria-label="t('winrate.progress', progress)"
          />
          <span class="block text-xs tabular-nums text-toned">{{ t('winrate.progress', progress) }}</span>
        </template>
        <span
          v-else-if="idle"
          class="flex min-h-9 items-center gap-1.5 text-sm font-semibold text-primary"
        >
          <UIcon
            name="i-lucide-play"
            class="size-4"
          />
          {{ t('winrate.start', { total: progress.total }) }}
        </span>
        <span
          v-else
          class="block text-2xl font-bold leading-none"
        >–</span>
      </button>
    </section>
    <UAlert
      v-if="ready && state.blocked"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t('winrate.noThreads')"
    />

    <!-- One card a problem: a slice of its evidence, one thing to do, and the way to the whole analysis. -->
    <ol class="space-y-2">
      <li
        v-for="(p, i) in list"
        :key="p.kind"
        class="rounded-lg border"
        :class="open === p.kind ? 'border-error/40' : 'border-default'"
      >
        <button
          type="button"
          class="flex min-h-12 w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left -outline-offset-2"
          :aria-expanded="open === p.kind"
          :aria-controls="`problem-${p.kind}`"
          @click="picked = open === p.kind ? '' : p.kind"
        >
          <span
            aria-hidden="true"
            class="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-inverted"
          >{{ i + 1 }}</span>
          <strong class="min-w-0 flex-1 text-[15px] font-semibold leading-5">{{ p.title }}</strong>
          <UIcon
            name="i-lucide-chevron-down"
            class="size-4 shrink-0 text-toned"
            :class="{ 'rotate-180': open === p.kind }"
          />
        </button>
        <div
          v-if="open === p.kind"
          :id="`problem-${p.kind}`"
          class="space-y-3 px-3 pb-3"
        >
          <!-- Our best hit into each threat we cannot hurt, against the half of its HP a solid answer takes. -->
          <ul
            v-if="p.kind === 'noAnswer'"
            class="space-y-1.5 text-[13px]"
          >
            <li
              v-for="row in weakRows.slice(0, SLICE)"
              :key="row.threat.name"
              class="grid grid-cols-[1.5rem_minmax(0,7rem)_minmax(0,1fr)_2.5rem] items-center gap-1.5"
            >
              <PokemonSprite
                :species="battleForme(row.threat.name, row.threat.items[0]?.name ?? '')"
                class="size-6"
              />
              <span class="min-w-0 font-semibold">
                <span class="block truncate">{{ row.threat.name }}</span>
                <ThreatSet
                  :nature="row.threat.nature"
                  :sp="row.threat.spread"
                />
              </span>
              <span
                aria-hidden="true"
                class="relative h-2 rounded-full bg-accented/60"
              ><span
                 class="block h-full rounded-full bg-error"
                 :style="{ width: `${Math.min(100, row.answer?.max ?? 0)}%` }"
               /><span
                 class="absolute -top-1 h-4 border-l-2 border-dashed border-(--ui-text-toned)"
                 :style="{ left: `${SOLID}%` }"
               /></span>
              <strong class="text-right tabular-nums text-error">{{ row.answer?.max ?? 0 }}%</strong>
            </li>
            <li
              v-if="weakRows.length > SLICE"
              class="text-right text-xs text-toned"
            >
              {{ t('problems.rest', { n: weakRows.length - SLICE }) }}
            </li>
          </ul>

          <template v-else-if="p.kind === 'ko'">
            <table class="-mx-[3px] w-[calc(100%+6px)] max-w-none table-fixed border-separate border-spacing-x-[3px] border-spacing-y-0 text-center">
              <colgroup>
                <col>
                <col
                  v-for="(m, n) in team"
                  :key="n"
                  class="w-[30px]"
                >
              </colgroup>
              <thead>
                <tr>
                  <td />
                  <th
                    v-for="(m, n) in team"
                    :key="n"
                    scope="col"
                    :title="m.species"
                  >
                    <PokemonSprite
                      :species="formes[n]!"
                      class="mx-auto size-7"
                    />
                    <span class="sr-only">{{ m.species }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in koRows.slice(0, SLICE)"
                  :key="row.threat.name"
                >
                  <th
                    scope="row"
                    class="font-semibold"
                  >
                    <span class="flex items-center gap-1 text-left">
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
                    </span>
                  </th>
                  <td
                    v-for="(hit, n) in row.incoming"
                    :key="n"
                    class="py-[1.5px]"
                  >
                    <ThreatCell :hit="hit" />
                  </td>
                </tr>
              </tbody>
            </table>
            <p class="flex items-center gap-1.5 text-[13px] leading-[18px]">
              <template v-if="exposed">
                <PokemonSprite
                  :species="exposed.forme"
                  class="size-6"
                />
                <span class="min-w-0 flex-1">{{ t('problems.exposed', { ...exposed, total }) }}</span>
              </template>
              <span
                v-if="koRows.length > SLICE"
                class="ml-auto shrink-0 text-xs text-toned"
              >{{ t('problems.rest', { n: koRows.length - SLICE }) }}</span>
            </p>
          </template>

          <table
            v-else-if="p.kind === 'type'"
            class="-mx-[3px] w-[calc(100%+6px)] max-w-none table-fixed border-separate border-spacing-[3px] text-center"
          >
            <colgroup>
              <col class="w-16">
            </colgroup>
            <thead>
              <tr>
                <td />
                <th
                  v-for="(m, n) in team"
                  :key="n"
                  scope="col"
                  :title="m.species"
                >
                  <PokemonSprite
                    :species="formes[n]!"
                    class="mx-auto size-7"
                  />
                  <span class="sr-only">{{ m.species }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in exposedRows.slice(0, SLICE)"
                :key="row.type"
              >
                <th scope="row">
                  <TypeBadge
                    :type="row.type"
                    class="h-7 w-full"
                  />
                </th>
                <td
                  v-for="(x, n) in row.mults"
                  :key="n"
                  class="h-7 rounded text-xs font-bold"
                  :class="TYPE_CELL[x]?.tone"
                >
                  <span :class="{ 'sr-only': x === 1 }">{{ TYPE_CELL[x]?.text ?? `${x}×` }}</span>
                </td>
              </tr>
            </tbody>
          </table>

          <ul
            v-else-if="p.kind === 'roles'"
            class="space-y-1.5"
          >
            <li
              v-for="id in p.missing"
              :key="id"
              class="flex min-h-10 items-center gap-2.5 rounded-lg border border-dashed border-error bg-error/10 px-3 py-1.5 text-sm font-semibold"
            >
              <UIcon
                name="i-lucide-x"
                class="size-[18px] shrink-0 text-error"
              />
              {{ t(`roles.${id}`) }}
            </li>
          </ul>

          <!-- Bars against the fastest threat: the team's fastest closes the list, for the gap. -->
          <ul
            v-else-if="p.kind === 'speed'"
            class="space-y-1.5 text-[13px]"
          >
            <li
              v-for="row in [...p.faster.slice(0, SLICE), { ...p.fastest, mine: true }]"
              :key="row.name"
              class="grid grid-cols-[1.5rem_minmax(0,7rem)_minmax(0,1fr)_2rem] items-center gap-1.5"
            >
              <PokemonSprite
                :species="'mine' in row ? formes[team.findIndex(m => m.species === row.name)] ?? row.name : row.name"
                class="size-6"
              />
              <span class="min-w-0">
                <span
                  class="block truncate"
                  :class="'mine' in row ? 'font-semibold text-primary' : ''"
                >{{ row.name }}<span
                  v-if="'mine' in row"
                  class="sr-only"
                > {{ t('speed.yours') }}</span></span>
                <ThreatSet
                  v-for="set in speeds.filter(s => s.name === row.name && s.mine === ('mine' in row)).slice(0, 1)"
                  :key="set.name"
                  :nature="set.nature"
                  :sp="set.sp"
                />
              </span>
              <span
                aria-hidden="true"
                class="h-2 rounded-full bg-accented/60"
              ><span
                class="block h-full rounded-full"
                :class="'mine' in row ? 'bg-primary' : 'bg-inverted/60'"
                :style="{ width: `${100 * row.speed / fastest}%` }"
              /></span>
              <strong class="text-right tabular-nums">{{ row.speed }}</strong>
            </li>
          </ul>

          <template v-else>
            <ul class="space-y-1">
              <li
                v-for="row in worst"
                :key="row.opponent"
              >
                <WinRateRow v-bind="row" />
              </li>
            </ul>
            <p
              v-if="costly"
              class="flex items-center gap-1.5 text-[13px] leading-[18px]"
            >
              <span class="text-xs text-toned">{{ t('winrate.hangs') }}</span>
              <PokemonSprite
                :species="formes[team.findIndex(m => m.species === costly!.mine)] ?? costly.mine"
                class="size-6"
              />
              <span class="min-w-0 flex-1 font-semibold text-error">{{ t('winrate.chip', { mine: costly.mine, delta: pointsText(costly.gap) }) }}</span>
            </p>
          </template>

          <div class="flex gap-2">
            <UButton
              :icon="p.action.icon"
              class="min-h-11 min-w-0 flex-1 justify-center"
              @click="p.action.run"
            >
              <span class="truncate">{{ p.action.label }}</span>
            </UButton>
            <UButton
              color="neutral"
              variant="outline"
              trailing-icon="i-lucide-chevron-right"
              class="min-h-11 shrink-0"
              @click="go(p.screen, p.kind)"
            >
              {{ p.more }}
            </UButton>
          </div>
        </div>
      </li>
    </ol>
    <p
      v-if="clear || (list.length && !weakRows.length && !list.some(p => p.kind === 'ko'))"
      class="flex items-center gap-2 px-1 text-[13px] leading-[18px] text-success"
    >
      <UIcon
        name="i-lucide-check"
        class="size-4 shrink-0"
      />
      {{ list.length ? t('problems.good', { n: total }) : t('problems.none') }}
    </p>

    <!-- Every analysis in full, with what it found. -->
    <nav
      :aria-label="t('nav.label')"
      class="flex gap-1 min-[380px]:gap-1.5"
    >
      <button
        v-for="id in ANALYSES"
        :key="id"
        type="button"
        class="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-lg border border-default text-xs font-medium leading-[14px] hover:bg-elevated"
        @click="go(id)"
      >
        <span class="flex items-center gap-1">
          <UIcon
            :name="ICONS[id]"
            class="size-3.5 text-toned max-[379px]:hidden"
          />
          <span
            class="rounded-full px-1.5 py-0.5 text-[11px] font-bold tabular-nums"
            :class="counts[id].bad ? 'bg-error/10 text-error' : 'bg-elevated text-toned'"
          >{{ counts[id].text }}</span>
        </span>
        {{ t(`nav.${id}`) }}
      </button>
    </nav>

    <UButton
      block
      color="neutral"
      variant="outline"
      icon="i-lucide-sparkles"
      class="min-h-12"
      @click="advising = true"
    >
      {{ t('problems.askAll') }}
    </UButton>
  </div>
</template>

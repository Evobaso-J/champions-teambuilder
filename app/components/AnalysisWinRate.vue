<script setup lang="ts">
import { shrunk } from '~~/shared/calibration'
import { battleForme } from '~~/shared/dex'
import playbook from '~~/shared/playbook.json'
import { WATCHED, field, margin, tally } from '~~/shared/field'
import { SURE_PAIRS, killer, watchable, weights } from '~~/shared/reasons'
import { TOTAL } from '~~/shared/scout'
import { showdownReplay } from '~~/shared/replay'
import type { Replay } from '~/composables/useSimulation'

const { t } = useI18n()
const team = useTeam()
const { state, start, reset, scout, stopScout, judge } = useSimulation()

const ready = computed(() => team.value.every(m => m.moves.length > 0))
/** Every game between two top teams has one winner, so together they average exactly half. */
const average = 50
/** A good team is within this many points of the common teams' average. */
const TOLERANCE = 3
const target = average - TOLERANCE

const rate = computed(() => (state.value.games ? state.value.wins / state.value.games : 0))
const percent = computed(() => Math.round(100 * rate.value))
const error = computed(() => Math.round(margin(rate.value, state.value.games)))
const low = computed(() => Math.max(0, percent.value - error.value))
const high = computed(() => Math.min(100, percent.value + error.value))
/** Above or below the target, and whether the interval leaves that open. */
const reading = computed(() =>
  `${percent.value >= target ? 'above' : 'below'}${low.value < target && high.value >= target ? 'Unsure' : 'Sure'}`)
const caveat = ref(false)
/** What a simulated rate is worth in real matches, in points: the bot overstates its edge. */
const real = (rate: number) => Math.round(100 * shrunk(rate))
/** Over all opponents: the mean of what each one's rate is worth, since the fit is per matchup. */
const realAll = computed(() => {
  const played = state.value.opponents.filter(o => o.games)
  return Math.round(played.reduce((sum, o) => sum + shrunk(o.wins / o.games), 0) / (played.length || 1) * 100)
})

const rows = computed(() => field
  .map((o, index) => ({ index, names: o.members.map(m => m.species).join(', '), ...state.value.opponents[index]! }))
  .filter(r => r.games > 0)
  .sort((a, b) => a.wins / a.games - b.wins / b.games))
type Result = { games: number, wins: number, ties?: number }
/** Games as blocks: the won ones, then the tied, then the lost. */
function blocks(row: Result) {
  const { won, tied, lost } = tally(row)
  return [...Array<string>(won).fill('won'), ...Array<string>(tied).fill('tied'), ...Array<string>(lost).fill('lost')]
}
/** Wins as people write them: a tie is half a win, "2,5". */
const score = (row: Result) => t('winrate.score', { wins: row.wins.toLocaleString('it'), games: row.games })
const standing = (row: Result) => (2 * row.wins < row.games ? 'behind' : 2 * row.wins > row.games ? 'ahead' : 'level')
const TONE = {
  behind: { box: 'border-error/40 bg-error/10', text: 'text-error' },
  ahead: { box: 'border-success/40 bg-success/10', text: 'text-success' },
  level: { box: 'border-accented bg-elevated/50', text: 'text-toned' },
}

/** The opponent whose games are open, by its place in the field. */
const watching = ref(-1)
// A new run or a changed team empties the result: the opponent then has no row, and the list comes back.
const opp = computed(() => rows.value.find(r => r.index === watching.value))
/** While a run is on, more games are kept than are shown. */
const kept = computed(() => watchable(opp.value?.replays ?? [], WATCHED))
/** Against the open opponent: the Pokémon its games hang on, and the foe that knocks the team out. */
const why = computed(() => opp.value && { weights: weights([opp.value.why], [opp.value]), killer: killer(opp.value.why) })
/** Over all opponents: the Pokémon the result hangs on, and the leads. */
const hangs = computed(() => weights(state.value.opponents.map(o => o.why), state.value.opponents))
const hangLeads = computed(() => weights(state.value.opponents.map(o => o.why), state.value.opponents, p => p.leads, SURE_PAIRS))

/** A lead seen in fewer games than this says too little to be listed. */
const MIN_LEAD = 8
/** The three leads seen most, not the three worst: picking the worst of many would show luck. */
const frequent = (seen: Record<string, { games: number, wins: number }>) => Object.entries(seen)
  .filter(([, c]) => c.games >= MIN_LEAD)
  .sort((a, b) => b[1].games - a[1].games)
  .slice(0, 3)
  .map(([names, c]) => ({ names, games: c.games, percent: Math.round(100 * c.wins / c.games), margin: Math.round(margin(c.wins / c.games, c.games)) }))
const leads = computed(() => opp.value && { foe: frequent(opp.value.why.foeLeads), mine: frequent(opp.value.why.leads) })
/** The arrangements the search found for the open opponent, by name. */
const best = computed(() => opp.value?.best?.map((b) => {
  const names = (four: number[]) => four.map(i => team.value[i]?.species).join(' + ')
  return { lead: names(b.lead), back: names(b.back), games: b.games, percent: Math.round(100 * b.wins / b.games), margin: Math.round(margin(b.wins / b.games, b.games)) }
}))

type Downloads = { save: (file: { filename: string, data: string }) => Promise<unknown> }
type Host = { claude?: { use?: (name: string) => Promise<Downloads | null> } }
/** '' | 'saved' | 'failed' | 'blocked' */
const exported = ref('')

/** A Claude artifact can neither open tabs nor load Showdown's viewer, so there the replay can only be saved. */
const canOpen = !(window as Host).claude

/** A game as a Showdown replay page, at an address of this browser's own. */
function replayUrl(replay: Replay) {
  const data = showdownReplay(replay.log, replay.seat, t('replay.you'), t('replay.foe'))
  return { data, url: URL.createObjectURL(new Blob([data], { type: 'text/html' })) }
}

/** Opens a game in Showdown's replay viewer, in a new tab. */
function openReplay(replay: Replay) {
  const page = replayUrl(replay)
  exported.value = window.open(page.url, '_blank') ? '' : 'blocked'
  // The new tab needs the address until it has loaded.
  setTimeout(() => URL.revokeObjectURL(page.url), 60_000)
}

/** Saves a game as a Showdown replay file. */
async function exportReplay(replay: Replay) {
  const { data, url } = replayUrl(replay)
  const filename = `replay-${opp.value!.names.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')}-${replay.game + 1}.html`
  try {
    // Inside a Claude artifact a page cannot start a download itself: the host saves the file.
    const downloads = await (window as Host).claude?.use?.('downloads')
    if (downloads) {
      await downloads.save({ filename, data })
    }
    else {
      Object.assign(document.createElement('a'), { href: url, download: filename }).click()
    }
    exported.value = 'saved'
  }
  catch {
    exported.value = 'failed'
  }
  finally {
    URL.revokeObjectURL(url)
  }
}

const root = ref<HTMLElement>()
/** Swaps the list of opponents for one opponent's games, or back, and takes focus along. */
async function show(index: number) {
  const from = watching.value
  exported.value = ''
  watching.value = index
  await nextTick()
  if (index >= 0) {
    window.scrollTo(0, 0)
    focusHeading(root.value!)
  }
  // Back on the list, focus returns to the opponent that was open, which also scrolls it into view.
  else root.value?.querySelector<HTMLElement>(`[data-opponent="${from}"]`)?.focus()
}

// An opponent's games are judged when it is opened, or as soon as what was in the way has ended.
watch(() => [watching.value, state.value.scouting, state.value.running, state.value.judging] as const, ([index]) => {
  if (index >= 0) judge(index)
})

// A new run or a changed team empties the result: the open replay goes with it, so a later run does not reopen it.
watch(() => state.value.games, (games) => {
  if (!games) watching.value = -1
})
</script>

<template>
  <!-- One opponent's games, in place of the screen. -->
  <div
    v-if="opp"
    ref="root"
    class="space-y-3"
  >
    <UButton
      color="neutral"
      variant="outline"
      icon="i-lucide-chevron-left"
      class="min-h-11"
      @click="show(-1)"
    >
      {{ t('winrate.back') }}
    </UButton>
    <div>
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="font-semibold">
          {{ t('winrate.against') }}
        </h2>
        <span
          class="whitespace-nowrap font-semibold tabular-nums"
          :class="TONE[standing(opp)].text"
        >{{ score(opp) }} · {{ t(`winrate.${standing(opp)}`) }}</span>
      </div>
      <div
        aria-hidden="true"
        class="mt-1 flex gap-1"
      >
        <PokemonSprite
          v-for="m in field[opp.index]!.members"
          :key="m.species"
          :species="battleForme(m.species, m.item)"
          class="size-10"
        />
      </div>
      <p class="mt-0.5 text-xs leading-[18px] text-toned">
        {{ opp.names }}
      </p>
      <p class="mt-1 text-sm text-toned">
        {{ t('winrate.real', { percent: real(opp.wins / opp.games) }) }}
      </p>
    </div>
    <div
      v-if="why && (why.killer || why.weights.length)"
      class="space-y-1 rounded-lg border border-default px-3 py-2.5"
    >
      <h3 class="font-semibold">
        {{ t('winrate.why') }}
      </h3>
      <ul class="list-disc space-y-1 pl-4 text-sm">
        <li
          v-for="w in why.weights"
          :key="w.mine"
        >
          {{ t(w.gap < 0 ? 'winrate.weightBad' : 'winrate.weightGood', { mine: w.mine, with: Math.round(100 * w.with.rate), without: Math.round(100 * w.without.rate), games: w.with.games, rest: w.without.games }) }}
        </li>
        <li v-if="why.killer">
          {{ t('winrate.whyKiller', why.killer) }}
        </li>
      </ul>
      <p class="text-xs text-toned">
        {{ t('winrate.whyNote', { games: opp.games }) }}
      </p>
    </div>
    <div
      v-if="leads && (leads.foe.length || leads.mine.length)"
      class="space-y-1 rounded-lg border border-default px-3 py-2.5"
    >
      <h3 class="font-semibold">
        {{ t('winrate.leads') }}
      </h3>
      <template
        v-for="side in (['foe', 'mine'] as const)"
        :key="side"
      >
        <template v-if="leads[side].length">
          <p class="text-sm font-medium">
            {{ t(`winrate.leads_${side}`) }}
          </p>
          <ul class="list-disc space-y-0.5 pl-4 text-sm">
            <li
              v-for="l in leads[side]"
              :key="l.names"
            >
              {{ t('winrate.leadRow', l) }}
            </li>
          </ul>
        </template>
      </template>
      <p class="text-xs text-toned">
        {{ t('winrate.leadsNote', { min: MIN_LEAD }) }}
      </p>
    </div>
    <div
      v-if="team.length === 6"
      class="space-y-1.5 rounded-lg border border-default px-3 py-2.5"
    >
      <h3 class="font-semibold">
        {{ t('winrate.best') }}
      </h3>
      <template v-if="best">
        <ol class="list-decimal space-y-0.5 pl-5 text-sm">
          <li
            v-for="b in best"
            :key="b.lead + b.back"
          >
            {{ t('winrate.bestRow', b) }}
          </li>
        </ol>
        <p class="text-xs text-toned">
          {{ t('winrate.bestBase', { percent: Math.round(100 * opp.wins / opp.games) }) }}
        </p>
      </template>
      <div
        v-if="state.scouting"
        class="space-y-2"
      >
        <div class="flex items-center gap-2.5">
          <p
            role="status"
            class="flex-1 text-[13px] leading-[18px]"
          >
            {{ t('winrate.running', { games: state.scouting.games, total: state.scouting.total }) }}
          </p>
          <UButton
            color="neutral"
            variant="subtle"
            icon="i-lucide-square"
            class="min-h-11"
            @click="stopScout"
          >
            {{ t('winrate.stop') }}
          </UButton>
        </div>
        <UProgress
          :model-value="state.scouting.games"
          :max="state.scouting.total"
          :aria-label="t('winrate.progress', { games: state.scouting.games, total: state.scouting.total })"
        />
      </div>
      <!-- The search is the same games every time: once found, there is nothing to run again. -->
      <template v-else-if="!best">
        <UButton
          icon="i-lucide-search"
          class="min-h-11"
          :disabled="state.running"
          @click="scout(opp.index)"
        >
          {{ t('winrate.bestSearch') }}
        </UButton>
        <p class="text-xs text-toned">
          {{ t('winrate.bestHint', { total: TOTAL }) }}
        </p>
      </template>
    </div>
    <p
      v-if="!opp.replays.length"
      class="text-sm text-muted"
    >
      {{ t('winrate.noReplays') }}
    </p>
    <template v-else>
      <p class="text-[13px] leading-[18px] text-toned">
        {{ t('winrate.watchHint') }}
      </p>
      <p
        v-if="state.judging"
        role="status"
        class="text-[13px] leading-[18px]"
      >
        {{ t('winrate.judging', { games: state.judging.games, total: state.judging.total }) }}
      </p>
      <ul class="divide-y divide-default rounded-lg border border-default">
        <li
          v-for="(game, i) in kept"
          :key="game.game"
          class="flex items-center gap-2 py-1.5 pl-3 pr-1.5"
        >
          <span class="flex-1 text-sm font-semibold tabular-nums">
            {{ t('winrate.gameN', { n: i + 1 }) }}
            <span :class="game.tied ? 'text-toned' : game.won ? 'text-success' : 'text-error'">· {{ t(game.tied ? 'winrate.tied' : game.won ? 'winrate.won' : 'winrate.lost') }}</span>
          </span>
          <UButton
            v-if="canOpen"
            icon="i-lucide-external-link"
            class="min-h-11"
            :aria-label="t('winrate.openN', { n: i + 1 })"
            @click="openReplay(game)"
          >
            {{ t('winrate.open') }}
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            class="min-h-11"
            :aria-label="t('winrate.exportN', { n: i + 1 })"
            @click="exportReplay(game)"
          >
            <template v-if="!canOpen">
              {{ t('winrate.export') }}
            </template>
          </UButton>
        </li>
      </ul>
      <p class="text-xs text-muted">
        {{ t(canOpen ? 'winrate.openHint' : 'winrate.exportHint') }}
      </p>
      <p
        v-if="exported"
        class="text-xs"
        :class="exported === 'saved' ? 'text-success' : 'text-error'"
        role="status"
      >
        {{ t(`winrate.${exported}`) }}
      </p>
    </template>
  </div>

  <div
    v-else
    ref="root"
    class="space-y-3"
  >
    <ScreenHead
      :title="t('nav.winrate')"
      :verdict="state.games
        ? t('winrate.verdict', { percent, margin: error, games: state.games, target })
        : state.running ? t('winrate.progress', { games: 0, total: state.total }) : t('winrate.verdictNone')"
      :count="state.games ? `${percent}%` : '–'"
      :bad="state.games > 0 && percent < target"
    />

    <div
      v-if="state.games"
      class="space-y-2.5 rounded-lg border border-default px-3 py-3.5"
      aria-live="polite"
    >
      <p class="flex flex-wrap items-baseline gap-2">
        <span class="text-[56px] font-bold leading-[56px] tracking-tight tabular-nums">{{ percent }}%</span>
        <span class="text-xl text-toned">± {{ error }}</span>
        <span class="ml-auto text-xs text-toned">{{ t('winrate.played', { n: state.games }) }}</span>
      </p>
      <p class="font-medium">
        {{ t(`winrate.${reading}`, { target }) }}
      </p>
      <p class="text-sm text-toned">
        {{ t('winrate.real', { percent: realAll }) }}
      </p>
      <!-- Drawn from the three numbers the list below states in words. -->
      <div
        aria-hidden="true"
        class="relative h-7"
      >
        <div class="absolute inset-x-0 top-2 h-3 rounded-full bg-accented/60" />
        <div
          class="absolute top-2 h-3 rounded-full bg-red-300"
          :style="{ left: `${low}%`, width: `${high - low}%` }"
        />
        <div
          class="absolute inset-y-0 border-l-2 border-dashed border-(--ui-text-toned)"
          :style="{ left: `${target}%` }"
        />
        <div
          class="absolute top-[3px] -ml-0.5 h-[22px] w-1 rounded-sm bg-inverted"
          :style="{ left: `${percent}%` }"
        />
      </div>
      <ul class="space-y-0.5 text-xs text-toned">
        <li>
          <span
            aria-hidden="true"
            class="mr-1.5 inline-block h-2.5 w-1 bg-inverted"
          />{{ t('winrate.legendRate', { percent }) }}
        </li>
        <li>
          <span
            aria-hidden="true"
            class="mr-1.5 inline-block size-2.5 bg-red-300"
          />{{ t('winrate.legendMargin', { low, high }) }}
        </li>
        <li>
          <span
            aria-hidden="true"
            class="mr-2 inline-block h-2.5 border-l-2 border-dashed border-(--ui-text-toned)"
          />{{ t('winrate.legendTarget', { target, average }) }}
        </li>
      </ul>
    </div>

    <p
      v-if="!ready"
      class="text-sm text-warning"
    >
      {{ t('winrate.needMoves') }}
    </p>
    <div
      v-else-if="state.running"
      class="space-y-2"
    >
      <div class="flex items-center gap-2.5">
        <p
          role="status"
          class="flex-1 text-[13px] leading-[18px]"
        >
          {{ t('winrate.running', { games: state.games, total: state.total }) }}
          {{ t('winrate.threads', { n: state.threads ?? 0 }, state.threads ?? 0) }}
        </p>
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-square"
          class="min-h-11"
          @click="reset"
        >
          {{ t('winrate.stop') }}
        </UButton>
      </div>
      <UProgress
        :model-value="state.games"
        :max="state.total"
        :aria-label="t('winrate.progress', { games: state.games, total: state.total })"
      />
    </div>
    <UAlert
      v-if="ready && state.blocked"
      color="error"
      variant="subtle"
      icon="i-lucide-triangle-alert"
      :title="t('winrate.noThreads')"
    />
    <div
      v-if="ready && !state.running"
      class="flex gap-2"
    >
      <UButton
        icon="i-lucide-play"
        class="min-h-11 flex-1 justify-center"
        @click="start(1000)"
      >
        {{ t('winrate.quick') }}
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-play"
        class="min-h-11 flex-1 justify-center"
        @click="start(4000)"
      >
        {{ t('winrate.precise') }}
      </UButton>
    </div>

    <div
      v-if="state.games && !state.running"
      class="space-y-1 rounded-lg border border-default px-3 py-2.5"
    >
      <h3 class="font-semibold">
        {{ t('winrate.hangs') }}
      </h3>
      <ul
        v-if="hangs.length || hangLeads.length"
        class="list-disc space-y-1 pl-4 text-sm"
      >
        <li
          v-for="w in hangs"
          :key="w.mine"
        >
          {{ t(w.gap < 0 ? 'winrate.weightBad' : 'winrate.weightGood', { mine: w.mine, with: Math.round(100 * w.with.rate), without: Math.round(100 * w.without.rate), games: w.with.games, rest: w.without.games }) }}
        </li>
        <li
          v-for="w in hangLeads"
          :key="w.mine"
        >
          {{ t('winrate.weightLead', { mine: w.mine, with: Math.round(100 * w.with.rate), without: Math.round(100 * w.without.rate), games: w.with.games, rest: w.without.games }) }}
        </li>
      </ul>
      <p
        v-else
        class="text-sm"
      >
        {{ t('winrate.hangsNone') }}
      </p>
      <p class="text-xs text-toned">
        {{ t('winrate.hangsNote') }}
      </p>
    </div>

    <template v-if="rows.length">
      <h3 class="pt-1 font-semibold">
        {{ t('winrate.matchups') }}
      </h3>
      <ul class="grid gap-1.5 sm:grid-cols-2">
        <li
          v-for="row in rows"
          :key="row.index"
          class="flex"
        >
          <button
            type="button"
            class="flex min-w-0 flex-1 flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold leading-[14px]"
            :class="TONE[standing(row)].box"
            :aria-label="t(tally(row).tied ? 'winrate.opponentTied' : 'winrate.opponent', { title: row.names, ...tally(row) })"
            :data-opponent="row.index"
            @click="show(row.index)"
          >
            <span class="flex w-full items-center justify-between gap-2">
              <span class="flex min-w-0">
                <PokemonSprite
                  v-for="m in field[row.index]!.members"
                  :key="m.species"
                  :species="battleForme(m.species, m.item)"
                  class="size-9"
                />
              </span>
              <span class="whitespace-nowrap text-sm tabular-nums">{{ score(row) }}</span>
            </span>
            <span class="flex flex-wrap gap-0.5">
              <span
                v-for="(result, i) in blocks(row)"
                :key="i"
                class="size-2.5 rounded-xs"
                :class="`game-${result}`"
              />
            </span>
          </button>
        </li>
      </ul>
      <p
        aria-hidden="true"
        class="flex gap-4 text-xs text-toned"
      >
        <span class="flex items-center gap-1.5"><span class="game-won size-2.5 rounded-xs" />{{ t('winrate.won') }}</span>
        <span
          v-if="state.opponents.some(o => o.ties)"
          class="flex items-center gap-1.5"
        ><span class="game-tied size-2.5 rounded-xs" />{{ t('winrate.tied') }}</span>
        <span class="flex items-center gap-1.5"><span class="game-lost size-2.5 rounded-xs" />{{ t('winrate.lost') }}</span>
      </p>
    </template>

    <div class="rounded-lg border border-warning/40 bg-warning/10 text-warning">
      <button
        type="button"
        class="flex min-h-11 w-full items-center gap-2 px-3 text-left text-[13px] font-semibold -outline-offset-2"
        :aria-expanded="caveat"
        @click="caveat = !caveat"
      >
        <UIcon
          name="i-lucide-flask-conical"
          class="size-4 shrink-0"
        />
        <span class="flex-1">{{ t('winrate.experimental') }}</span>
        <UIcon
          name="i-lucide-chevron-down"
          class="size-4 shrink-0"
          :class="{ 'rotate-180': caveat }"
        />
      </button>
      <p
        v-if="caveat"
        class="px-3 pb-3 text-xs leading-[18px]"
      >
        {{ t('winrate.caveat', { games: playbook.games }) }}
      </p>
    </div>
    <p class="text-xs text-muted">
      {{ t('winrate.intro', { teams: field.length }) }}
    </p>
  </div>
</template>

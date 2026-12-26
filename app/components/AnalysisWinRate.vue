<script setup lang="ts">
import { shrunk } from '~~/shared/calibration'
import { battleForme } from '~~/shared/dex'
import playbook from '~~/shared/playbook.json'
import { field, margin, tally } from '~~/shared/field'
import { SURE_PAIRS, killer, weights } from '~~/shared/reasons'
import { GAMES, TOTAL } from '~~/shared/scout'
import { showdownReplay } from '~~/shared/replay'
import type { Replay } from '~/composables/useSimulation'

const { t } = useI18n()
const team = useTeam()
const { state, start, reset, scout, stopScout } = useSimulation()
/** The numbers are shown once the run is over: while it plays they jump about, and a jumping number reads as a result. */
const done = computed(() => state.value.games > 0 && !state.value.running)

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

/** The forme to draw for a Pokémon named by species: one of the user's, or one of an opponent's. */
function forme(species: string, members: { species: string, item: string }[] = team.value) {
  const m = members.find(x => x.species === species)
  return m ? battleForme(m.species, m.item) : species
}
type Result = { games: number, wins: number }
const standing = (row: Result) => (2 * row.wins < row.games ? 'behind' : 2 * row.wins > row.games ? 'ahead' : 'level')
const TONE = { behind: 'text-error', ahead: 'text-success', level: 'text-toned' }
/** A win rate's cell in the list, as the threats' grid: the worse, the darker, fixed in both themes, text at 4.5:1 on each. */
const heat = (p: number) => (p >= 60
  ? 'bg-green-100 text-green-950'
  : p >= 50
    ? 'bg-zinc-100 text-zinc-900'
    : p >= 40
      ? 'bg-red-200 text-red-950'
      : p >= 25 ? 'bg-red-400 text-zinc-950' : 'bg-red-800 text-white')
/** Where a rate's margin of error lies on a bar from 0 to 100. */
function band(percent: number, margin: number) {
  const from = Math.max(0, percent - margin)
  return { left: `${from}%`, width: `${Math.min(100, percent + margin) - from}%` }
}
/**
 * A weight as the page draws it: the two pooled rates in whole points, and the gap in points with its direction.
 * The gap is `weights()`'s own, taken opponent by opponent: the pooled rates also move with whom the Pokémon is brought against.
 */
function shown(w: ReturnType<typeof weights>[number]) {
  const sides = [w.with, w.without].map(side => ({ percent: Math.round(100 * side.rate), games: side.games }))
  return { mine: w.mine, names: w.mine.split(' + '), sides, up: w.gap > 0, points: `${w.gap > 0 ? '+' : '−'}${Math.abs(Math.round(100 * w.gap))}` }
}

/** The opponent whose games are open, by its place in the field. */
const watching = ref(-1)
// A new run or a changed team empties the result: the opponent then has no row, and the list comes back.
const opp = computed(() => rows.value.find(r => r.index === watching.value))
/** The games kept to watch, the won ones first: they are there to show how the matchup is played. */
const kept = computed(() => {
  const games = opp.value?.replays ?? []
  return [...games.filter(g => g.won), ...games.filter(g => !g.won)]
})
/** Against the open opponent: the Pokémon its games hang on, and the foe that knocks the team out. */
const why = computed(() => opp.value && { weights: weights([opp.value.why], [opp.value]).map(shown), killer: killer(opp.value.why) })
/** Over all opponents: the Pokémon the result hangs on, then the leads. */
const chips = computed(() => {
  const patterns = state.value.opponents.map(o => o.why)
  return [
    ...weights(patterns, state.value.opponents).map(w => ({ ...shown(w), lead: false })),
    ...weights(patterns, state.value.opponents, p => p.leads, SURE_PAIRS).map(w => ({ ...shown(w), lead: true })),
  ]
})
/** The chip whose two rates are on show. */
const chip = ref('')
const evidence = computed(() => chips.value.find(c => c.mine === chip.value))

/** A lead seen in fewer games than this says too little to be listed. */
const MIN_LEAD = 8
/** The three leads seen most, not the three worst: picking the worst of many would show luck. */
const frequent = (seen: Record<string, { games: number, wins: number }>) => Object.entries(seen)
  .filter(([, c]) => c.games >= MIN_LEAD)
  .sort((a, b) => b[1].games - a[1].games)
  .slice(0, 3)
  .map(([names, c]) => ({ names, pair: names.split(' + '), games: c.games, percent: Math.round(100 * c.wins / c.games), margin: Math.round(margin(c.wins / c.games, c.games)) }))
const leads = computed(() => opp.value && { foe: frequent(opp.value.why.foeLeads), mine: frequent(opp.value.why.leads) })
/** The arrangements the search found for the open opponent, by species. */
const best = computed(() => opp.value?.best?.map((b) => {
  const names = (pair: number[]) => pair.flatMap(i => team.value[i]?.species ?? [])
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
/** The lines of the list's "Come si legge", in order. */
const HELP = ['sim', 'experimental', 'margin', 'target', 'real', 'hangs', 'cells'] as const

// A new run or a changed team empties the result: the open opponent and the open chip go with it, so a later run does not reopen them.
watch(() => state.value.games, (games) => {
  if (games) return
  watching.value = -1
  chip.value = ''
})
</script>

<template>
  <!-- One opponent's games, in place of the screen. -->
  <div
    v-if="opp"
    ref="root"
    class="space-y-3"
  >
    <div>
      <BlockHelp :label="t('winrate.ask.opp')">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-chevron-left"
          class="min-h-11"
          @click="show(-1)"
        >
          {{ t('winrate.back') }}
        </UButton>
        <template #help>
          {{ opp.names }}. {{ t('winrate.explain.opp') }}
        </template>
      </BlockHelp>
      <h2 class="mt-1 text-xs font-medium text-toned">
        {{ t('winrate.against') }}
      </h2>
      <div class="mt-1 flex gap-1">
        <PokemonSprite
          v-for="m in field[opp.index]!.members"
          :key="m.species"
          :species="battleForme(m.species, m.item)"
          :name="m.species"
          class="size-10"
        />
      </div>
      <p class="mt-2 flex flex-wrap items-baseline gap-x-2">
        <span
          class="text-[32px] font-bold leading-none tracking-tight tabular-nums"
          :class="TONE[standing(opp)]"
        >{{ Math.round(100 * opp.wins / opp.games) }}%</span>
        <span
          class="text-sm font-semibold"
          :class="TONE[standing(opp)]"
        >{{ t(`winrate.${standing(opp)}`) }}</span>
        <span class="ml-auto text-[13px] text-toned">{{ t('winrate.realLabel') }} <b class="font-semibold text-default">≈ {{ real(opp.wins / opp.games) }}%</b></span>
      </p>
      <div class="mt-2 flex items-center gap-2">
        <span
          aria-hidden="true"
          class="flex h-2 flex-1 overflow-hidden rounded-full"
        >
          <span
            class="game-won"
            :style="{ width: `${100 * tally(opp).won / opp.games}%` }"
          />
          <span
            class="bg-accented"
            :style="{ width: `${100 * tally(opp).tied / opp.games}%` }"
          />
          <span class="game-lost flex-1" />
        </span>
        <span class="text-xs tabular-nums text-toned">{{ t(tally(opp).tied ? 'winrate.tallyTied' : 'winrate.tally', tally(opp)) }} · {{ t('winrate.played', { n: opp.games }) }}</span>
      </div>
    </div>

    <section
      v-if="why && (why.killer || why.weights.length)"
      class="rounded-lg border border-default px-3.5 pb-3 pt-1"
    >
      <BlockHelp :label="t('winrate.ask.why')">
        <h3 class="text-[15px] font-semibold">
          {{ t('winrate.why') }}
        </h3>
        <template #help>
          {{ [...why.weights.map(w => w.mine), ...(why.killer ? [why.killer.foe] : [])].join(', ') }}. {{ t('winrate.explain.why', { games: opp.games }) }}
        </template>
      </BlockHelp>
      <div class="space-y-2">
        <div
          v-if="why.weights.length"
          aria-hidden="true"
          class="flex justify-end gap-2 text-[11px] leading-[14px] text-toned"
        >
          <span class="w-9 text-right">{{ t('winrate.colRate') }}</span>
          <span class="w-8 text-right">{{ t('winrate.colGames') }}</span>
        </div>
        <div
          v-for="w in why.weights"
          :key="w.mine"
          class="flex items-center gap-2"
        >
          <PokemonSprite
            :species="forme(w.mine)"
            :name="w.mine"
            class="size-9"
          />
          <div class="flex-1 space-y-1">
            <div
              v-for="(side, i) in w.sides"
              :key="i"
              class="grid grid-cols-[50px_1fr_36px_32px] items-center gap-2 tabular-nums"
            >
              <span class="text-xs text-toned">{{ t(`winrate.brought${i}`) }}</span>
              <span
                aria-hidden="true"
                class="flex h-2 overflow-hidden rounded-full"
              >
                <span
                  class="game-won"
                  :style="{ width: `${side.percent}%` }"
                />
                <span class="game-lost flex-1" />
              </span>
              <b class="text-right text-sm font-semibold">{{ side.percent }}%</b>
              <span class="text-right text-xs text-toned">{{ side.games }}<span class="sr-only"> {{ t('winrate.games') }}</span></span>
            </div>
          </div>
        </div>
        <div
          v-if="why.killer"
          class="flex items-center gap-2"
        >
          <PokemonSprite
            :species="forme(why.killer.foe, field[opp.index]!.members)"
            :name="why.killer.foe"
            class="size-9"
          />
          <div class="flex-1 space-y-1">
            <p class="flex justify-between gap-2 text-xs text-toned">
              <span>{{ t('winrate.killer') }}</span>
              <span class="tabular-nums"><b class="text-sm font-semibold text-default">{{ why.killer.kos }}</b> {{ t('winrate.killerOf', why.killer) }}</span>
            </p>
            <span
              aria-hidden="true"
              class="flex h-2 overflow-hidden rounded-full bg-elevated"
            >
              <span
                class="bg-inverted"
                :style="{ width: `${100 * why.killer.kos / why.killer.falls}%` }"
              />
            </span>
          </div>
        </div>
      </div>
    </section>

    <section
      v-if="leads && (leads.foe.length || leads.mine.length)"
      class="rounded-lg border border-default px-3.5 pb-3 pt-1"
    >
      <BlockHelp :label="t('winrate.ask.leads')">
        <h3 class="text-[15px] font-semibold">
          {{ t('winrate.leads') }}
        </h3>
        <template #help>
          <template
            v-for="side in (['foe', 'mine'] as const)"
            :key="side"
          >
            <template v-if="leads[side].length">
              {{ t(`winrate.leads_${side}`) }}: {{ leads[side].map(l => l.names).join(', ') }}.
            </template>
          </template>
          {{ t('winrate.explain.leads', { min: MIN_LEAD }) }}
        </template>
      </BlockHelp>
      <div class="space-y-2.5">
        <template
          v-for="side in (['foe', 'mine'] as const)"
          :key="side"
        >
          <div
            v-if="leads[side].length"
            class="space-y-1"
          >
            <div class="grid grid-cols-[74px_40px_28px_1fr_24px] items-end gap-1.5 text-[11px] leading-[14px] text-toned">
              <h4 class="text-xs font-semibold text-default">
                {{ t(`winrate.leads_${side}`) }}
              </h4>
              <span
                aria-hidden="true"
                class="text-right"
              >{{ t('winrate.colRate') }}</span>
              <span
                aria-hidden="true"
                class="col-start-5 text-right"
              >{{ t('winrate.colGames') }}</span>
            </div>
            <div
              v-for="l in leads[side]"
              :key="l.names"
              class="grid grid-cols-[74px_40px_28px_1fr_24px] items-center gap-1.5 tabular-nums"
            >
              <span class="flex gap-0.5">
                <PokemonSprite
                  v-for="name in l.pair"
                  :key="name"
                  :species="forme(name, side === 'foe' ? field[opp.index]!.members : team)"
                  :name="name"
                  class="size-9"
                />
              </span>
              <b class="text-right text-[15px] font-semibold">{{ l.percent }}%</b>
              <span class="text-xs text-toned">±{{ l.margin }}</span>
              <!-- The tick is the rate, the band its margin, the line the 50%. -->
              <span
                aria-hidden="true"
                class="relative h-2 rounded-full bg-elevated"
              >
                <span
                  class="absolute inset-y-0 rounded-full bg-accented"
                  :style="band(l.percent, l.margin)"
                />
                <span class="absolute -inset-y-0.5 left-1/2 w-px bg-(--ui-text-dimmed)" />
                <span
                  class="absolute -inset-y-[3px] -ml-0.5 w-1 rounded-sm"
                  :class="l.percent < 50 ? 'bg-error' : 'bg-success'"
                  :style="{ left: `${l.percent}%` }"
                />
              </span>
              <span class="text-right text-xs text-toned">{{ l.games }}<span class="sr-only"> {{ t('winrate.games') }}</span></span>
            </div>
          </div>
        </template>
      </div>
    </section>

    <template v-if="team.length === 6">
      <div
        v-if="state.scouting"
        class="flex items-center gap-2.5"
      >
        <div class="flex-1 space-y-1.5">
          <p
            role="status"
            class="text-[13px] leading-[18px] text-toned"
          >
            {{ t('winrate.progress', { games: gamesText(state.scouting.games), total: gamesText(state.scouting.total) }) }}
          </p>
          <UProgress
            :model-value="state.scouting.games"
            :max="state.scouting.total"
            :aria-label="t('winrate.progress', { games: gamesText(state.scouting.games), total: gamesText(state.scouting.total) })"
          />
        </div>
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
      <!-- The search is the same games every time: once found, there is nothing to run again. -->
      <BlockHelp
        v-else-if="!best"
        :label="t('winrate.ask.deep')"
      >
        <UButton
          icon="i-lucide-search"
          class="min-h-11 flex-1 justify-center"
          :disabled="state.running"
          @click="scout(opp.index)"
        >
          {{ t('winrate.deepen') }}
          <span class="font-normal">· {{ t('winrate.played', { n: gamesText(TOTAL) }) }}</span>
        </UButton>
        <template #help>
          {{ t('winrate.explain.deep') }}
        </template>
      </BlockHelp>
    </template>

    <template v-if="best">
      <section class="rounded-lg border border-default px-3.5 pb-3 pt-1">
        <BlockHelp :label="t('winrate.ask.best')">
          <h3 class="text-[15px] font-semibold">
            {{ t('winrate.best') }}
          </h3>
          <template #help>
            {{ best.map((b, i) => t('winrate.bestNames', { n: i + 1, lead: b.lead.join(' + '), back: b.back.join(' + ') })).join(' ') }}
            {{ t('winrate.explain.best', { total: gamesText(TOTAL) }) }}
          </template>
        </BlockHelp>
        <div class="space-y-2">
          <div
            aria-hidden="true"
            class="-mb-1 grid grid-cols-[14px_74px_1px_74px_1fr] gap-2 text-[11px] leading-[14px] text-toned"
          >
            <span class="col-start-2">{{ t('winrate.colLead') }}</span>
            <span class="col-start-4">{{ t('winrate.colBack') }}</span>
            <span class="text-right">{{ t('winrate.colRate') }}</span>
          </div>
          <div
            v-for="(b, i) in best"
            :key="i"
            class="space-y-1 tabular-nums"
          >
            <div class="grid grid-cols-[14px_74px_1px_74px_1fr] items-center gap-2">
              <span class="text-[13px] font-bold">{{ i + 1 }}</span>
              <template
                v-for="(pair, back) in [b.lead, b.back]"
                :key="back"
              >
                <span
                  v-if="back"
                  aria-hidden="true"
                  class="h-7 bg-accented"
                />
                <span class="flex gap-0.5">
                  <span class="sr-only">{{ t(back ? 'winrate.colBack' : 'winrate.colLead') }}</span>
                  <PokemonSprite
                    v-for="name in pair"
                    :key="name"
                    :species="forme(name)"
                    :name="name"
                    class="size-9"
                  />
                </span>
              </template>
              <span class="whitespace-nowrap text-right"><b class="text-[15px] font-semibold">{{ b.percent }}%</b> <span class="text-xs text-toned">±{{ b.margin }}</span></span>
            </div>
            <div class="grid grid-cols-[14px_1fr_auto] items-center gap-2">
              <!-- The tick is the rate, the band its margin, the dashes what the bot's own four win. -->
              <span
                aria-hidden="true"
                class="relative col-start-2 h-2 rounded-full bg-elevated"
              >
                <span
                  class="absolute inset-y-0 rounded-full bg-accented"
                  :style="band(b.percent, b.margin)"
                />
                <span
                  class="absolute -inset-y-1 border-l-2 border-dashed border-(--ui-text-toned)"
                  :style="{ left: `${Math.round(100 * opp.wins / opp.games)}%` }"
                />
                <span
                  class="absolute -inset-y-[3px] -ml-0.5 w-1 rounded-sm"
                  :class="b.percent < 50 ? 'bg-error' : 'bg-success'"
                  :style="{ left: `${b.percent}%` }"
                />
              </span>
              <span class="text-xs text-toned">{{ t('winrate.played', { n: b.games }) }}</span>
            </div>
          </div>
          <p class="flex items-center gap-1.5 pl-[22px] text-[11px] leading-[14px] text-toned">
            <span
              aria-hidden="true"
              class="h-3 border-l-2 border-dashed border-(--ui-text-toned)"
            />{{ t('winrate.bestBase', { percent: Math.round(100 * opp.wins / opp.games) }) }}
          </p>
        </div>
      </section>

      <section v-if="kept.length">
        <BlockHelp :label="t('winrate.ask.watch')">
          <h3 class="text-[15px] font-semibold">
            {{ t('winrate.watch') }}
          </h3>
          <template #help>
            {{ t('winrate.explain.watch', { games: GAMES[2] }) }} {{ t(canOpen ? 'winrate.openHint' : 'winrate.exportHint') }}
          </template>
        </BlockHelp>
        <!-- Two columns where a number, a result and two 44 px buttons fit side by side. -->
        <ul class="grid gap-1.5 min-[380px]:grid-cols-2">
          <li
            v-for="(game, i) in kept"
            :key="game.game"
            class="flex min-w-0 items-center rounded-lg border border-default pl-2"
          >
            <span class="w-[22px] shrink-0 text-sm font-semibold tabular-nums">{{ i + 1 }}</span>
            <span
              aria-hidden="true"
              class="mr-1.5 size-2.5 shrink-0 rounded-sm"
              :class="game.tied ? 'game-tied' : game.won ? 'game-won' : 'game-lost'"
            />
            <span
              class="min-w-0 flex-1 text-[13px] font-semibold"
              :class="game.tied ? 'text-toned' : game.won ? 'text-success' : 'text-error'"
            >{{ t(game.tied ? 'winrate.tied' : game.won ? 'winrate.won' : 'winrate.lost') }}</span>
            <UButton
              v-if="canOpen"
              variant="ghost"
              icon="i-lucide-external-link"
              class="size-11 shrink-0 justify-center"
              :aria-label="t('winrate.openN', { n: i + 1 })"
              :title="t('winrate.open')"
              @click="openReplay(game)"
            />
            <UButton
              color="neutral"
              variant="ghost"
              icon="i-lucide-download"
              class="size-11 shrink-0 justify-center"
              :aria-label="t('winrate.exportN', { n: i + 1 })"
              :title="t('winrate.export')"
              @click="exportReplay(game)"
            />
          </li>
        </ul>
        <p class="mt-1.5 flex min-h-4 flex-wrap items-center gap-x-3.5 text-[11px] leading-[14px] text-toned">
          <span
            v-if="canOpen"
            aria-hidden="true"
            class="flex items-center gap-1"
          ><UIcon
            name="i-lucide-external-link"
            class="size-3 text-primary"
          />{{ t('winrate.open') }}</span>
          <span
            aria-hidden="true"
            class="flex items-center gap-1"
          ><UIcon
            name="i-lucide-download"
            class="size-3"
          />{{ t('winrate.export') }}</span>
          <span
            v-if="exported"
            class="ml-auto text-xs"
            :class="exported === 'saved' ? 'text-success' : 'text-error'"
            role="status"
          >{{ t(`winrate.${exported}`) }}</span>
        </p>
      </section>
    </template>
  </div>

  <div
    v-else
    ref="root"
    class="space-y-3.5"
  >
    <div class="flex items-center justify-between gap-2">
      <h2 class="text-lg font-bold">
        {{ t('nav.winrate') }}
      </h2>
      <UBadge
        color="warning"
        variant="subtle"
        class="rounded-full px-2.5 font-semibold"
      >
        {{ t('winrate.experimental') }}
      </UBadge>
    </div>

    <section
      :aria-label="t('winrate.result')"
      class="space-y-3 rounded-lg border border-default p-3"
    >
      <div
        v-if="done"
        class="space-y-3"
        aria-live="polite"
      >
        <div class="flex items-end gap-2.5">
          <span class="text-[44px] font-bold leading-none tracking-tight tabular-nums">{{ percent }}%</span>
          <p class="pb-0.5 text-[13px] leading-[18px] tabular-nums">
            <span class="block"><b class="font-semibold">± {{ error }}</b> <span class="text-toned">· {{ t('winrate.played', { n: gamesText(state.games) }) }}</span></span>
            <span class="block text-toned">{{ t('winrate.real', { percent: realAll }) }}</span>
          </p>
        </div>
        <!-- Drawn from the numbers its name states in words. -->
        <div
          role="img"
          :aria-label="`${t('winrate.bar', { percent, low, high })} ${t(`winrate.${reading}`, { target })}`"
          class="relative h-[30px]"
        >
          <div class="absolute inset-x-0 top-1.5 h-2 rounded-full bg-accented/60" />
          <div
            class="absolute top-1.5 h-2 bg-inverted/40"
            :style="{ left: `${low}%`, width: `${high - low}%` }"
          />
          <div
            class="absolute top-0.5 -ml-px h-4 w-[3px] rounded-sm bg-inverted"
            :style="{ left: `${percent}%` }"
          />
          <div
            class="absolute top-0 h-5 border-l-2 border-dashed border-(--ui-text-toned)"
            :style="{ left: `${target}%` }"
          />
          <span
            class="absolute top-[18px] -translate-x-full whitespace-nowrap pr-0.5 text-[11px] leading-3 text-toned"
            :style="{ left: `${target}%` }"
          >{{ t('winrate.target', { target }) }}</span>
        </div>
      </div>
      <p
        v-else-if="!state.running"
        class="text-sm text-toned"
      >
        {{ t('winrate.verdictNone') }}
      </p>

      <p
        v-if="!ready"
        class="text-sm text-warning"
      >
        {{ t('winrate.needMoves') }}
      </p>
      <div
        v-else-if="state.running"
        class="flex items-center gap-2.5"
      >
        <div class="flex-1 space-y-1">
          <UProgress
            :model-value="state.games"
            :max="state.total"
            :aria-label="t('winrate.progress', { games: gamesText(state.games), total: gamesText(state.total) })"
          />
          <p
            role="status"
            class="text-xs text-toned"
          >
            {{ t('winrate.progress', { games: gamesText(state.games), total: gamesText(state.total) }) }} · {{ t('winrate.threads', { n: state.threads ?? 0 }, state.threads ?? 0) }}
          </p>
        </div>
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
      <!-- The two runs as one control: the quick one is the usual choice. -->
      <div
        v-else
        class="flex overflow-hidden rounded-lg border border-accented"
      >
        <button
          v-for="(games, i) in [1000, 4000]"
          :key="games"
          type="button"
          class="flex min-h-11 flex-1 items-center justify-center gap-1.5 font-semibold -outline-offset-2"
          :class="i ? 'border-l border-accented' : 'bg-inverted text-inverted'"
          @click="start(games)"
        >
          <UIcon
            name="i-lucide-play"
            class="size-4"
          />
          {{ t(i ? 'winrate.precise' : 'winrate.quick') }}
        </button>
      </div>
      <UAlert
        v-if="ready && state.blocked"
        color="error"
        variant="subtle"
        icon="i-lucide-triangle-alert"
        :title="t('winrate.noThreads')"
      />

      <template v-if="done">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-toned">{{ t('winrate.hangs') }}</span>
          <button
            v-for="c in chips"
            :key="c.mine"
            type="button"
            class="flex min-h-11 items-center gap-0.5 rounded-full border py-0 pl-1 pr-2.5 text-sm font-bold tabular-nums"
            :class="[chip === c.mine ? 'border-inverted bg-elevated' : 'border-accented', c.up ? 'text-success' : 'text-error']"
            :aria-expanded="chip === c.mine"
            aria-controls="winrate-evidence"
            :aria-label="t(c.lead ? 'winrate.chipLead' : 'winrate.chip', { mine: c.mine, delta: c.points })"
            :title="c.mine"
            @click="chip = chip === c.mine ? '' : c.mine"
          >
            <PokemonSprite
              v-for="name in c.names"
              :key="name"
              :species="forme(name)"
              class="size-9"
            />
            <UIcon
              :name="c.up ? 'i-lucide-arrow-up' : 'i-lucide-arrow-down'"
              class="size-3.5"
            />
            {{ c.points }}
          </button>
          <span
            v-if="!chips.length"
            class="text-xs"
          >{{ t('winrate.hangsNone') }}</span>
        </div>
        <!-- The two rates behind a chip, with the games each is measured on. -->
        <div
          v-if="evidence"
          id="winrate-evidence"
          class="grid grid-cols-[auto_1fr_auto] items-center gap-x-2 gap-y-1.5 rounded-md bg-elevated/60 px-2.5 py-2 text-[13px] tabular-nums"
        >
          <span class="col-span-full font-semibold">{{ evidence.mine }} <span class="font-normal text-toned">· {{ t('winrate.chipNote', { points: evidence.points }) }}</span></span>
          <template
            v-for="(side, i) in evidence.sides"
            :key="i"
          >
            <span class="text-toned">{{ t(`winrate.${evidence.lead ? 'lead' : 'brought'}${i}`) }}</span>
            <span
              aria-hidden="true"
              class="flex h-2.5 overflow-hidden rounded-full"
            >
              <span
                class="game-won"
                :style="{ width: `${side.percent}%` }"
              />
              <span class="game-lost flex-1" />
            </span>
            <span><b>{{ side.percent }}%</b> <span class="text-toned">· {{ t('winrate.played', { n: gamesText(side.games) }) }}</span></span>
          </template>
        </div>
      </template>
    </section>

    <section
      v-if="done"
      :aria-label="t('winrate.matchups')"
    >
      <div
        aria-hidden="true"
        class="grid grid-cols-[minmax(0,216px)_minmax(36px,1fr)_44px] gap-2 px-2 pb-1 text-[11px] leading-[14px] text-toned"
      >
        <span>{{ t('winrate.colTeams', { n: rows.length }) }}</span>
        <span>{{ t('winrate.colBar') }}</span>
        <span class="text-center">{{ t('winrate.colRate') }}</span>
      </div>
      <ul>
        <li
          v-for="row in rows"
          :key="row.index"
          class="border-t border-default"
        >
          <button
            type="button"
            class="grid min-h-[52px] w-full grid-cols-[minmax(0,216px)_minmax(36px,1fr)_44px] items-center gap-2 rounded-lg px-2 py-1 text-left -outline-offset-2"
            :aria-label="t(tally(row).tied ? 'winrate.opponentTied' : 'winrate.opponent', { title: row.names, ...tally(row) })"
            :data-opponent="row.index"
            @click="show(row.index)"
          >
            <span class="flex min-w-0">
              <PokemonSprite
                v-for="m in field[row.index]!.members"
                :key="m.species"
                :species="battleForme(m.species, m.item)"
                :name="m.species"
                class="size-9 max-[379px]:size-7"
              />
            </span>
            <!-- One bar: won, tied, lost. The exact counts are in the button's name and on the opponent's screen. -->
            <span class="flex h-2.5 overflow-hidden rounded-full">
              <span
                class="game-won"
                :style="{ width: `${100 * tally(row).won / row.games}%` }"
              />
              <span
                class="bg-accented"
                :style="{ width: `${100 * tally(row).tied / row.games}%` }"
              />
              <span class="game-lost flex-1" />
            </span>
            <!-- The site's heatmap cell: coloured, and always with its number. -->
            <span
              class="flex h-9 items-center justify-center rounded text-sm font-bold tabular-nums ring-1 ring-inset ring-black/10"
              :class="heat(Math.round(100 * row.wins / row.games))"
            >{{ Math.round(100 * row.wins / row.games) }}%</span>
          </button>
        </li>
      </ul>
    </section>

    <HowToRead>
      <dl class="space-y-2">
        <div
          v-for="term in HELP"
          :key="term"
        >
          <dt class="inline font-semibold text-default">
            {{ t(`winrate.term.${term}`) }}
          </dt>
          {{ ' ' }}
          <dd class="inline">
            {{ t(`winrate.help.${term}`, { teams: field.length, replays: gamesText(playbook.games), target, average }) }}
            <template v-if="term === 'margin' && done">
              {{ t('winrate.range', { low, high }) }}
            </template>
            <template v-if="term === 'target' && done">
              {{ t(`winrate.${reading}`, { target }) }}
            </template>
          </dd>
        </div>
      </dl>
    </HowToRead>
  </div>
</template>

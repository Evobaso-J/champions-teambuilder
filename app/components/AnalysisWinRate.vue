<script setup lang="ts">
import playbook from '~~/shared/playbook.json'
import { field, margin } from '~~/shared/field'
import { readReplay, showdownReplay } from '~~/shared/replay'
import type { ReplayEvent } from '~~/shared/replay'
import type { Replay } from '~~/app/composables/useSimulation'

const { t, te } = useI18n()
const team = useTeam()
const { state, start, reset } = useSimulation()

// A result belongs to the team it was played with.
watch(team, reset, { deep: true })

const ready = computed(() => team.value.every(m => m.moves.length > 0))
/** Every game between two top teams has one winner, so together they average exactly half. */
const average = 50
/** A good team is within this many points of the common teams' average. */
const TOLERANCE = 3
const target = average - TOLERANCE

const rate = computed(() => (state.value.games ? state.value.wins / state.value.games : 0))
const percent = computed(() => Math.round(100 * rate.value))
const error = computed(() => Math.round(margin(rate.value, state.value.games)))
/** The opponent whose kept games are open, and which of them is shown. */
const watching = ref<{ title: string, replays: Replay[] } | null>(null)
const game = ref(0)
const open = computed({ get: () => !!watching.value, set: (v) => { if (!v) watching.value = null } })
const events = computed(() => {
  const replay = watching.value?.replays[game.value]
  return replay ? readReplay(replay.log, replay.seat) : []
})
/** The sentence for an event. Kinds with a known cause, a target or a winner have a text of their own. */
function sentence(e: ReplayEvent) {
  const key = e.kind === 'win'
    ? (e.mine ? 'winMine' : 'winTheirs')
    : e.kind === 'move' && !e.target ? 'moveAlone' : e.by && te(`replay.${e.kind}By`) ? `${e.kind}By` : e.kind
  // Stats and status conditions come as the simulator's short codes.
  const what = e.what && te(`replay.stat.${e.what}`)
    ? t(`replay.stat.${e.what}`)
    : e.what && te(`replay.condition.${e.what}`) ? t(`replay.condition.${e.what}`) : e.what
  return t(`replay.${key}`, { who: e.who, target: e.target, what, hp: e.hp, n: e.n, by: e.by, side: t(e.mine ? 'replay.you' : 'replay.foe') })
}

type Downloads = { save: (file: { filename: string, data: string }) => Promise<unknown> }
type Host = { claude?: { use?: (name: string) => Promise<Downloads | null> } }
/** '' | 'saved' | 'failed' | 'blocked' */
const exported = ref('')

/** A Claude artifact can neither open tabs nor load Showdown's viewer, so there the replay can only be saved. */
const canOpen = !(window as Host).claude

/** The game on show as a Showdown replay page, at an address of this browser's own. */
function replayUrl() {
  const replay = watching.value?.replays[game.value]
  if (!replay) return
  const data = showdownReplay(replay.log, replay.seat, t('replay.you'), t('replay.foe'))
  return { data, url: URL.createObjectURL(new Blob([data], { type: 'text/html' })) }
}

/** Opens the game on show in Showdown's replay viewer, in a new tab. */
function openReplay() {
  const page = replayUrl()
  if (!page) return
  exported.value = window.open(page.url, '_blank') ? '' : 'blocked'
  // The new tab needs the address until it has loaded.
  setTimeout(() => URL.revokeObjectURL(page.url), 60_000)
}

/** Saves the game on show as a Showdown replay file. */
async function exportReplay() {
  const page = replayUrl()
  if (!page) return
  const { data, url } = page
  const filename = `replay-${watching.value!.title.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '')}-${game.value + 1}.html`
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

function watch10(row: { title: string, replays: Replay[] }) {
  game.value = 0
  exported.value = ''
  watching.value = row
}

const rows = computed(() => field
  .map((o, i) => ({ names: o.members.map(m => m.species).join(', '), title: `${o.rank}. ${o.author} (${o.record})`, ...state.value.opponents[i]! }))
  .filter(r => r.games > 0)
  .sort((a, b) => a.wins / a.games - b.wins / b.games))
</script>

<template>
  <div class="space-y-4">
    <UAlert
      color="warning"
      variant="subtle"
      icon="i-lucide-flask-conical"
      :title="t('winrate.experimental')"
      :description="t('winrate.caveat', { games: playbook.games })"
    />
    <p class="text-sm text-muted">
      {{ t('winrate.intro', { teams: field.length }) }}
    </p>

    <p
      v-if="!ready"
      class="text-sm text-warning"
    >
      {{ t('winrate.needMoves') }}
    </p>
    <div
      v-else
      class="flex flex-wrap gap-2"
    >
      <UButton
        v-if="state.running"
        color="neutral"
        variant="subtle"
        icon="i-lucide-square"
        @click="reset"
      >
        {{ t('winrate.stop') }}
      </UButton>
      <template v-else>
        <UButton
          icon="i-lucide-play"
          @click="start(team, 30)"
        >
          {{ t('winrate.quick') }}
        </UButton>
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-play"
          @click="start(team, 100)"
        >
          {{ t('winrate.precise') }}
        </UButton>
      </template>
    </div>

    <UProgress
      v-if="state.running"
      :model-value="state.games"
      :max="state.total"
      :aria-label="t('winrate.progress', { games: state.games, total: state.total })"
    />

    <div
      v-if="state.games"
      class="space-y-3"
      aria-live="polite"
    >
      <div class="rounded-lg border border-default p-4">
        <p class="text-4xl font-bold tabular-nums">
          {{ percent }}% <span class="text-lg font-normal text-muted">± {{ error }}</span>
        </p>
        <p class="text-sm text-muted">
          {{ t('winrate.progress', { games: state.games, total: state.total }) }}
        </p>
      </div>
      <dl class="grid grid-cols-2 gap-2 text-center text-sm">
        <div class="rounded-lg bg-elevated/40 p-2">
          <dt class="text-xs text-muted">
            {{ t('winrate.average') }}
          </dt>
          <dd class="font-semibold tabular-nums">
            {{ average }}%
          </dd>
        </div>
        <div class="rounded-lg bg-elevated/40 p-2">
          <dt class="text-xs text-muted">
            {{ t('winrate.target') }}
          </dt>
          <dd class="font-semibold tabular-nums">
            {{ target }}%
          </dd>
        </div>
      </dl>

      <div v-if="rows.length">
        <h3 class="mb-1 font-medium">
          {{ t('winrate.matchups') }}
        </h3>
        <ul class="divide-y divide-default text-sm">
          <li
            v-for="row in rows"
            :key="row.title"
            class="flex items-start justify-between gap-3 py-2"
          >
            <span class="min-w-0">
              <span class="block font-medium">{{ row.title }}</span>
              <span class="block text-muted">{{ row.names }}</span>
            </span>
            <span class="shrink-0 text-right tabular-nums">
              <strong :class="row.wins / row.games < 0.4 ? 'text-error' : ''">{{ Math.round(100 * row.wins / row.games) }}%</strong>
              <span class="block text-xs text-dimmed">{{ t('winrate.of', { games: row.games }) }}</span>
              <UButton
                size="xs"
                color="neutral"
                variant="subtle"
                icon="i-lucide-eye"
                class="mt-1"
                @click="watch10(row)"
              >
                {{ t('winrate.watch') }}
              </UButton>
            </span>
          </li>
        </ul>
      </div>
    </div>

    <UModal
      v-model:open="open"
      :title="watching?.title"
      :description="t('winrate.watchHint')"
    >
      <template #body>
        <div
          class="mb-3 flex flex-wrap gap-1"
          role="group"
          :aria-label="t('winrate.games')"
        >
          <UButton
            v-for="(replay, i) in watching?.replays"
            :key="i"
            size="sm"
            :color="replay.won ? 'success' : 'error'"
            :variant="i === game ? 'solid' : 'subtle'"
            :aria-pressed="i === game"
            @click="game = i"
          >
            {{ i + 1 }} {{ t(replay.won ? 'winrate.won' : 'winrate.lost') }}
          </UButton>
        </div>
        <div class="mb-3 space-y-1">
          <div class="flex flex-wrap gap-2">
            <UButton
              v-if="canOpen"
              icon="i-lucide-external-link"
              @click="openReplay"
            >
              {{ t('winrate.open') }}
            </UButton>
            <UButton
              color="neutral"
              variant="subtle"
              icon="i-lucide-download"
              @click="exportReplay"
            >
              {{ t('winrate.export') }}
            </UButton>
          </div>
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
        </div>
        <ol class="space-y-1 text-sm">
          <li
            v-for="(e, i) in events"
            :key="i"
            :class="e.kind === 'turn' || e.kind === 'win' ? 'pt-2 font-semibold' : e.detail ? 'pl-4 text-xs text-muted' : e.mine ? 'text-primary' : ''"
          >
            {{ sentence(e) }}
          </li>
        </ol>
      </template>
    </UModal>
  </div>
</template>

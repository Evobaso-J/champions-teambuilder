<script setup lang="ts">
import { modifiedSpeed, pickedSpeed } from '~~/shared/analysis'
import type { SpeedLine } from '~~/shared/analysis'
import { SPECIES, SP_MAX, STATS, emptyMember, emptySp, meta, usualSpeed } from '~~/shared/dex'
import type { Member, UsualSpeed } from '~~/shared/dex'

type Side = 'mine' | 'foe'

const { t } = useI18n()
const { speeds, threats: common } = useAnalysis()
const trickRoom = ref(false)
const tailwind = reactive<Record<Side, boolean>>({ mine: false, foe: false })
const sideStage = reactive<Record<Side, number>>({ mine: 0, foe: 0 })
/** One row's own stage and forme, by its key. They hold on this screen only. */
const stages = ref<Record<string, number>>({})
const formes = ref<Record<string, string>>({})
const open = ref('')

/** Pokémon the player added to compare, with the spread they have now and their most common one, if known. */
interface Pick { key: string, member: Member, usual?: UsualSpeed }
const picks = ref<Pick[]>([])
let added = 0
function add(species: string) {
  const usual = usualSpeed(species)
  // On the threats' side, so its key starts like theirs; the number lets the same Pokémon in twice, with two spreads.
  const key = `false#${added++}`
  picks.value.push({
    key,
    usual,
    member: {
      ...emptyMember(species),
      item: meta.pokemon.find(p => p.name === species)?.items[0]?.name ?? '',
      nature: usual?.nature ?? 'Hardy',
      sp: usual?.sp ? { ...usual.sp } : { ...emptySp(), spe: usual?.spe ?? SP_MAX },
    },
  })
  open.value = key
  // Once the picker has faded out (100 ms) and handed focus back, which scrolls up to it: the new row may be far down the ladder.
  setTimeout(() => {
    const detail = document.getElementById(`speed-${key}`)
    detail?.parentElement?.querySelector('button')?.focus({ preventScroll: true })
    detail?.scrollIntoView({ block: 'center' })
  }, 250)
}
function remove(key: string) {
  picks.value = picks.value.filter(p => p.key !== key)
  stages.value = Object.fromEntries(Object.entries(stages.value).filter(([k]) => k !== key))
  formes.value = Object.fromEntries(Object.entries(formes.value).filter(([k]) => k !== key))
  refocusLater()
}
/** Whose spread a row has: the player's, the most common one, or one chosen here. */
function source(row: SpeedLine, pick?: Pick) {
  if (!pick) return row.mine ? t('speed.yourSet') : row.share === undefined ? t('speed.chosenSet') : t('speed.mostUsed', { n: row.share })
  const { usual, member } = pick
  if (!usual) return t('speed.unknownSet')
  if (usual.nature !== member.nature || STATS.some(s => usual.sp ? usual.sp[s] !== member.sp[s] : s === 'spe' && usual.spe !== member.sp.spe)) return t('speed.chosenSet')
  return usual.share ? t('speed.mostUsed', { n: usual.share }) : t('speed.mostUsedSet')
}

const SIDES: Side[] = ['foe', 'mine']
/** Screen pixels per point of speed between two rows, up to a ceiling: Tailwind doubles the distances. */
const SCALE = 2
const MAX_GAP = 40
/** Gaps this wide or wider say how wide they are. */
const LABELLED = 10

const sideOf = (mine: boolean): Side => (mine ? 'mine' : 'foe')
const keyOf = (row: { name: string, mine: boolean }) => `${row.mine}${row.name}`
const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`)
const mult = (stage: number) => String(Math.round((stage >= 0 ? (2 + stage) / 2 : 2 / (2 - stage)) * 100) / 100).replace('.', ',')
/** "Mega Y" for Raichu-Mega-Y. Floette-Eternal's Mega is Floette-Mega, so the name is not always a prefix. */
function formLabel(row: SpeedLine, forme: string) {
  if (forme === row.name) return t('speed.base')
  return (forme.startsWith(`${row.name}-`) ? forme.slice(row.name.length + 1) : /Mega.*/.exec(forme)?.[0] ?? forme).replaceAll('-', ' ')
}

function setStage(key: string, stage: number) {
  stages.value = { ...stages.value, [key]: stage }
}
/** A side's stage replaces the stages set on its rows one by one. */
function setSideStage(side: Side, stage: number) {
  sideStage[side] = stage
  stages.value = Object.fromEntries(Object.entries(stages.value).filter(([key]) => !key.startsWith(String(side === 'mine'))))
}

const dirty = computed(() => trickRoom.value || SIDES.some(s => tailwind[s] || sideStage[s])
  || Object.keys(stages.value).length + Object.keys(formes.value).length > 0)
function reset() {
  trickRoom.value = false
  Object.assign(tailwind, { mine: false, foe: false })
  Object.assign(sideStage, { mine: 0, foe: 0 })
  stages.value = {}
  formes.value = {}
}

const ladder = computed(() => {
  const lines: (SpeedLine & { key: string, pick?: Pick })[] = [
    ...speeds.value.map(row => ({ ...row, key: keyOf(row) })),
    ...picks.value.map(pick => ({ ...pickedSpeed(pick.member), key: pick.key, pick })),
  ]
  const rows = lines.map((row) => {
    const { key } = row
    const side = sideOf(row.mine)
    const form = row.forms.find(f => f.forme === formes.value[key]) ?? row.forms.find(f => f.forme === row.forme)!
    const stage = stages.value[key] ?? sideStage[side]
    return { ...row, key, form, stage, tailwind: tailwind[side], now: modifiedSpeed(form.speed, stage, tailwind[side]) }
  }).sort((a, b) => (trickRoom.value ? a.now - b.now : b.now - a.now))
  return rows.map((row, i) => {
    // A tie that matters: the same speed as a Pokémon of the other side.
    const tie = rows.some(o => o.now === row.now && o.mine !== row.mine)
    const changed = row.stage !== 0 || row.tailwind
    return {
      ...row,
      gap: i ? Math.abs(rows[i - 1]!.now - row.now) : 0,
      changed,
      set: t('speed.set', { nature: row.nature, spread: spreadText(row.sp, s => t(`stat.${s}`)) }) + (row.share === undefined ? '' : ` · ${row.share}%`),
      notes: [
        tie && t('speed.tie'),
        row.stage !== 0 && signed(row.stage),
        row.tailwind && t('speed.tailwind'),
        changed && t('speed.was', { n: row.form.speed }),
      ].filter(Boolean).join(' · '),
      steps: [
        `${formLabel(row, row.form.forme)} ${row.form.speed}`,
        row.stage !== 0 && t('speed.stageStep', { stage: signed(row.stage), mult: mult(row.stage), n: modifiedSpeed(row.form.speed, row.stage, false) }),
        row.tailwind && t('speed.tailwindStep', { n: row.now }),
        !changed && t('speed.noMods'),
      ].filter(Boolean).join(changed ? ' → ' : ' · '),
    }
  })
})

/** The meta's threats only: an added Pokémon is there to compare, not to count. */
const threats = computed(() => ladder.value.filter(r => !r.mine && !r.pick).length)
/** Threats that move before every member, whichever way the order runs. */
const faster = computed(() => {
  const top = ladder.value.find(r => r.mine)
  return top ? ladder.value.filter(r => !r.mine && !r.pick && (trickRoom.value ? r.now < top.now : r.now > top.now)).length : 0
})
</script>

<template>
  <div class="space-y-3">
    <ScreenHead
      :title="t('nav.speed')"
      :verdict="t('speed.verdict', faster)"
      :count="`${faster} / ${threats}`"
      :bad="faster > 0"
    />
    <p class="text-xs text-toned">
      {{ t('speed.level') }}
    </p>

    <section class="overflow-hidden rounded-lg border border-accented">
      <div class="flex min-h-11 items-center justify-between gap-2 bg-elevated pl-3 pr-1">
        <h3 class="text-[13px] font-bold">
          {{ t('speed.modifiers') }}
        </h3>
        <button
          v-if="dirty"
          type="button"
          class="min-h-11 px-2.5 text-xs font-semibold underline"
          @click="reset"
        >
          {{ t('speed.reset') }}
        </button>
      </div>
      <div class="grid grid-cols-2 border-t border-accented">
        <div
          v-for="side in SIDES"
          :key="side"
          class="px-3 pb-2.5 pt-2 text-[13px] last:border-l last:border-accented"
        >
          <p
            class="text-xs font-bold"
            :class="side === 'mine' ? 'text-primary' : 'text-toned'"
          >
            {{ t(side === 'mine' ? 'speed.mine' : 'speed.threats') }}
          </p>
          <!-- The whole row is the switch's label, so it is one 44 px target. -->
          <label class="flex min-h-11 cursor-pointer items-center justify-between gap-2">
            <span class="font-semibold">{{ t('speed.tailwind') }} <span class="font-normal text-toned">×2</span></span>
            <USwitch v-model="tailwind[side]" />
          </label>
          <div class="flex min-h-11 items-center justify-between gap-2">
            <span class="font-semibold">{{ t('speed.stage') }}</span>
            <SpeedStage
              :model-value="sideStage[side]"
              :label="t('speed.sideStage', { side: t(side === 'mine' ? 'speed.mine' : 'speed.threats') })"
              @update:model-value="setSideStage(side, $event)"
            />
          </div>
        </div>
      </div>
      <label class="flex min-h-12 cursor-pointer items-center gap-2.5 border-t border-accented px-3 text-[13px]">
        <span class="flex-1 font-semibold">{{ t('speed.trickRoom') }} <span class="font-normal text-toned">{{ t(trickRoom ? 'speed.on' : 'speed.off') }}</span></span>
        <USwitch v-model="trickRoom" />
      </label>
    </section>

    <USelectMenu
      model-value=""
      :items="SPECIES"
      :search-input="{ placeholder: t('form.search') }"
      :placeholder="t('speed.add')"
      :aria-label="t('speed.add')"
      icon="i-lucide-plus"
      :ui="{ base: 'min-h-11', item: 'min-h-11' }"
      size="xl"
      virtualize
      class="w-full"
      @update:model-value="$event && add($event)"
    />

    <div
      aria-hidden="true"
      class="grid grid-cols-[minmax(0,1fr)_2.75rem_minmax(0,1fr)] gap-1.5 text-xs font-semibold"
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
        class="absolute inset-0 grid grid-cols-[minmax(0,1fr)_2.75rem_minmax(0,1fr)] gap-1.5"
      >
        <span class="col-start-2 mx-auto w-0.5 bg-accented" />
      </div>
      <ol class="relative">
        <li
          v-for="row in ladder"
          :key="row.key"
        >
          <div
            aria-hidden="true"
            class="flex items-center justify-center"
            :style="{ height: `${Math.min(row.gap * SCALE, MAX_GAP)}px` }"
          >
            <span
              v-if="row.gap >= LABELLED"
              class="bg-default px-1.5 text-[10px] leading-[14px] tabular-nums text-muted"
            >{{ t('speed.gap', { n: row.gap }) }}</span>
          </div>
          <button
            type="button"
            class="grid min-h-11 w-full grid-cols-[minmax(0,1fr)_2.75rem_minmax(0,1fr)] items-center gap-1.5 rounded-lg py-0.5 text-left text-[13px]"
            :class="{ 'bg-elevated': open === row.key }"
            :aria-expanded="open === row.key"
            :aria-controls="`speed-${row.key}`"
            @click="open = open === row.key ? '' : row.key"
          >
            <span
              class="flex min-w-0 items-center gap-1"
              :class="row.mine ? 'col-start-3 row-start-1' : 'flex-row-reverse'"
            >
              <PokemonSprite
                :species="row.form.forme"
                class="size-6"
              />
              <span
                class="flex min-w-0 flex-col"
                :class="row.mine ? 'items-start' : 'items-end'"
              >
                <span
                  class="flex max-w-full items-center gap-1"
                  :class="{ 'flex-row-reverse': !row.mine }"
                >
                  <span
                    class="truncate font-semibold"
                    :class="{ 'rounded-md bg-primary px-2 py-px text-inverted': row.mine, 'rounded-md border border-inverted px-1.5': row.pick }"
                  >{{ row.name }}</span>
                  <!-- The column says whose it is; a screen reader has no column. -->
                  <span
                    v-if="row.mine"
                    class="sr-only"
                  >{{ t('speed.yours') }}</span>
                  <span
                    v-if="row.forms.length > 1"
                    class="shrink-0 rounded border border-accented px-1 text-[11px] font-semibold leading-[15px] text-toned"
                  >{{ formLabel(row, row.form.forme) }}</span>
                </span>
                <span
                  class="max-w-full text-[11px] leading-[14px] text-toned"
                  :class="{ 'text-right': !row.mine }"
                >{{ row.set }}</span>
                <span
                  v-if="row.notes"
                  class="max-w-full truncate text-[11px] font-bold leading-[15px]"
                >{{ row.notes }}</span>
              </span>
            </span>
            <span
              class="col-start-2 row-start-1 flex h-6 items-center justify-center rounded-full border font-bold tabular-nums"
              :class="row.mine ? 'border-inverted bg-inverted text-inverted' : row.changed ? 'border-inverted bg-default' : 'border-accented bg-default'"
            >{{ row.now }}</span>
          </button>
          <div
            v-if="open === row.key"
            :id="`speed-${row.key}`"
            class="mb-0.5 mt-1 space-y-2.5 rounded-lg border-2 border-inverted bg-default p-3"
          >
            <div class="flex items-baseline justify-between gap-2">
              <h3 class="text-sm font-bold">
                {{ row.name }}
              </h3>
              <span class="text-xs text-toned">{{ source(row, row.pick) }}</span>
            </div>
            <div v-if="row.forms.length > 1">
              <p class="mb-1 text-xs font-bold">
                {{ t('speed.forme') }}
              </p>
              <div class="flex gap-1.5">
                <button
                  v-for="form in row.forms"
                  :key="form.forme"
                  type="button"
                  class="flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center rounded-lg border-2 px-1 py-1.5 text-[13px]"
                  :class="form === row.form ? 'border-inverted bg-inverted text-inverted' : 'border-accented'"
                  :aria-pressed="form === row.form"
                  @click="formes[row.key] = form.forme"
                >
                  <span class="font-bold">{{ formLabel(row, form.forme) }}</span>
                  <span class="text-xs tabular-nums">{{ t('speed.points', { n: form.speed }) }}{{ form.pct === undefined ? '' : ` · ${form.pct}%` }}</span>
                </button>
              </div>
            </div>
            <div class="flex items-center justify-between gap-2.5">
              <span class="text-xs font-bold">{{ t('speed.stageOf') }}</span>
              <SpeedStage
                :model-value="row.stage"
                :label="t('speed.stageOf')"
                @update:model-value="setStage(row.key, $event)"
              />
            </div>
            <p class="border-t border-default pt-2 text-xs tabular-nums text-toned">
              {{ row.steps }}
            </p>
            <ThreatSpread
              v-if="!row.mine && !row.pick"
              :threat="common.find(p => p.name === row.name)!"
            />
            <template v-if="row.pick">
              <MemberSpread
                :member="row.pick.member"
                :speed-only="!row.pick.usual?.sp"
              />
              <UButton
                color="neutral"
                variant="subtle"
                icon="i-lucide-x"
                block
                class="min-h-11"
                @click="remove(row.key)"
              >
                {{ t('speed.remove') }}
              </UButton>
            </template>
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

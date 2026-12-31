<script setup lang="ts">
import { statsOf } from '~~/shared/analysis'
import { SPECIES, STATS, battleForme, emptyMember, illegalMoves, typesOf } from '~~/shared/dex'
import { parseTeam } from '~~/shared/team'

const EXAMPLE = `Sneasler @ White Herb
Ability: Unburden
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Close Combat
- Dire Claw
- Fake Out
- Protect

Incineroar @ Sitrus Berry
Ability: Intimidate
EVs: 32 HP / 2 Atk / 32 SpD
Careful Nature
- Fake Out
- Flare Blitz
- Parting Shot
- Darkest Lariat

Garchomp @ Choice Scarf
Ability: Rough Skin
EVs: 2 HP / 32 Atk / 32 Spe
Jolly Nature
- Stomping Tantrum
- Dragon Claw
- Poison Jab
- Rock Slide

Basculegion @ Focus Sash
Ability: Adaptability
EVs: 2 HP / 32 Atk / 32 Spe
Adamant Nature
- Wave Crash
- Aqua Jet
- Last Respects
- Protect

Heatran @ Heatranite
Ability: Flash Fire
EVs: 32 HP / 32 SpA / 2 SpD
Modest Nature
- Heat Wave
- Earth Power
- Substitute
- Protect

Floette-Eternal @ Floettite
Ability: Flower Veil
EVs: 2 HP / 32 SpA / 32 Spe
Timid Nature
- Moonblast
- Dazzling Gleam
- Calm Mind
- Protect`

const { t } = useI18n()
const team = useTeam()
const { editing, managing } = useReport()

/** The member whose detail is open under its row of tiles. */
const open = ref(-1)
// Closed when a Pokémon comes or goes, and when another team is imported.
watch([team, () => team.value.length], () => {
  open.value = -1
  // An emptied team has nothing to manage: the first screen takes over.
  if (!team.value.length) managing.value = false
})

const tiles = computed(() => team.value.map((m) => {
  const forme = battleForme(m.species, m.item)
  return { m, forme, types: typesOf(forme), stats: statsOf(m), illegal: illegalMoves(m) }
}))
/** Every stat bar is drawn against the team's highest stat, so bars compare across Pokémon. */
const top = computed(() => Math.max(1, ...tiles.value.flatMap(tile => STATS.map(s => tile.stats[s]))))
/** The detail sits after the last tile of the open member's row of two. */
const detailAfter = computed(() => (open.value < 0 ? -1 : Math.min(open.value | 1, team.value.length - 1)))

function add() {
  const free = SPECIES.find(s => !team.value.some(m => m.species === s))
  if (!free) return
  team.value.push(emptyMember(free))
  editing.value = team.value.length - 1
}

const importOpen = ref(false)
const paste = ref('')
const importNote = ref('')
/** The member the pasted Pokémon takes the place of; -1 when the paste is for the team. */
const replacing = ref(-1)
function openImport(at = -1) {
  replacing.value = at
  importNote.value = ''
  importOpen.value = true
}

function runImport(text: string) {
  const { members, unknown } = parseTeam(text)
  importNote.value = members.length
    ? (unknown.length ? t('import.unknown', { names: unknown.join(', ') }) : '')
    : t('import.none')
  if (!members.length) return false
  team.value = members
  // The new team's report is what comes next.
  managing.value = false
  return true
}

/** Puts the pasted Pokémon next to the ones the team has, or in the place of the member being replaced. */
function pastePokemon() {
  const { members, unknown } = parseTeam(paste.value)
  const room = 6 - team.value.length
  const at = replacing.value
  if (!members.length) importNote.value = t('import.none')
  else if (at >= 0 && members.length > 1) importNote.value = t('import.onlyOne')
  else if (at < 0 && members.length > room) importNote.value = t('import.noRoom', { n: members.length }, room)
  else {
    if (at >= 0) team.value.splice(at, 1, members[0]!)
    else team.value.push(...members)
    closeImport(unknown)
  }
}
/** Done, unless something was left out: then the note stays to be read, over an emptied field so it cannot go in twice. */
function closeImport(unknown: string[]) {
  paste.value = ''
  importNote.value = unknown.length ? t('import.unknown', { names: unknown.join(', ') }) : ''
  importOpen.value = unknown.length > 0
}

function confirmImport() {
  if (runImport(paste.value) && !importNote.value) importOpen.value = false
}
</script>

<template>
  <!-- No team yet: the first screen. With a team, the same controls live in a sheet the report opens. -->
  <section
    v-if="!team.length"
    class="space-y-3"
  >
    <h2 class="text-lg font-bold">
      {{ t('team.heading') }}
    </h2>
    <div class="flex gap-2">
      <UButton
        icon="i-lucide-plus"
        class="min-h-11 flex-1 justify-center"
        :disabled="team.length >= 6"
        @click="add"
      >
        {{ t('team.add') }}
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-clipboard-paste"
        class="min-h-11 flex-1 justify-center"
        @click="openImport()"
      >
        {{ t('team.import') }}
      </UButton>
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-sparkles"
        class="min-h-11 flex-1 justify-center"
        @click="runImport(EXAMPLE)"
      >
        {{ t('team.example') }}
      </UButton>
    </div>

    <p class="rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted">
      {{ t('team.empty') }}
    </p>
  </section>

  <USlideover
    v-model:open="managing"
    side="bottom"
    :title="t('team.heading')"
    :description="t('team.count', { n: team.length })"
    :close="{ class: 'size-11 justify-center' }"
    :ui="SHEET"
    @after:leave="refocusLater"
  >
    <template #body>
      <div class="space-y-3">
        <div class="flex gap-2">
          <UButton
            icon="i-lucide-plus"
            class="min-h-11 flex-1 justify-center"
            :disabled="team.length >= 6"
            @click="add"
          >
            {{ t('team.add') }}
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-clipboard-paste"
            class="min-h-11 flex-1 justify-center"
            @click="openImport()"
          >
            {{ t('team.import') }}
          </UButton>
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-trash-2"
            class="min-h-11 flex-1 justify-center"
            @click="team = []"
          >
            {{ t('team.clear') }}
          </UButton>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <template
            v-for="(tile, i) in tiles"
            :key="i"
          >
            <button
              type="button"
              class="flex min-w-0 flex-col gap-2.5 rounded-lg border p-2.5 text-left"
              :class="open === i ? 'border-inverted bg-elevated' : 'border-default'"
              :aria-expanded="open === i"
              @click="open = open === i ? -1 : i"
            >
              <span class="flex min-w-0 items-start gap-2">
                <PokemonSprite
                  :species="tile.forme"
                  class="size-10"
                />
                <span class="flex min-w-0 flex-1 flex-col gap-1">
                  <span class="flex items-start gap-1">
                    <span class="min-w-0 break-words font-semibold leading-[18px]">{{ tile.forme }}</span>
                    <UIcon
                      v-if="tile.illegal.length"
                      name="i-lucide-triangle-alert"
                      class="size-4 shrink-0 text-error"
                    />
                    <span
                      v-if="tile.illegal.length"
                      class="sr-only"
                    >{{ t('team.warning') }}</span>
                  </span>
                  <span class="flex flex-wrap gap-[3px]">
                    <TypeBadge
                      v-for="type in tile.types"
                      :key="type"
                      :type="type"
                    />
                  </span>
                </span>
              </span>
              <span class="grid grid-cols-3 gap-x-2.5 gap-y-2">
                <span
                  v-for="s in STATS"
                  :key="s"
                  class="flex min-w-0 flex-col gap-px"
                >
                  <span class="text-[10px] font-medium leading-3 tracking-wide text-muted">{{ t(`stat.${s}`) }}</span>
                  <span class="text-[15px] font-bold leading-[18px] tabular-nums">{{ tile.stats[s] }}</span>
                  <span
                    aria-hidden="true"
                    class="block h-[3px] rounded-sm bg-accented"
                  ><span
                    class="block h-full rounded-sm bg-zinc-500"
                    :style="{ width: `${Math.round(100 * tile.stats[s] / top)}%` }"
                  /></span>
                </span>
              </span>
            </button>

            <div
              v-if="detailAfter === i && tiles[open]"
              class="col-span-2 space-y-2.5 rounded-lg border border-inverted bg-elevated p-3"
            >
              <h3 class="font-semibold">
                {{ tiles[open]!.forme }}
              </h3>
              <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
                <dt class="text-muted">
                  {{ t('form.item') }}
                </dt>
                <dd class="font-medium">
                  <ItemSprite
                    :item="tiles[open]!.m.item"
                    class="size-5"
                  /> {{ tiles[open]!.m.item || t('team.noItem') }}
                </dd>
                <dt class="text-muted">
                  {{ t('form.ability') }}
                </dt>
                <dd class="font-medium">
                  {{ tiles[open]!.m.ability }}
                </dd>
                <dt class="text-muted">
                  {{ t('form.nature') }}
                </dt>
                <dd class="font-medium">
                  {{ tiles[open]!.m.nature }}
                </dd>
                <dt class="text-muted">
                  {{ t('form.points') }}
                </dt>
                <dd class="font-medium">
                  {{ spreadText(tiles[open]!.m.sp, s => t(`stat.${s}`)) }}
                </dd>
              </dl>
              <div>
                <h4 class="mb-1 text-xs text-muted">
                  {{ t('form.moves') }}
                </h4>
                <ul
                  v-if="tiles[open]!.m.moves.length"
                  class="grid grid-cols-2 gap-1.5"
                >
                  <li
                    v-for="move in tiles[open]!.m.moves"
                    :key="move"
                    class="rounded-md border border-default bg-default px-2 py-1.5 text-[13px] font-medium"
                  >
                    {{ move }}
                  </li>
                </ul>
                <p
                  v-else
                  class="text-[13px] font-medium"
                >
                  {{ t('team.noMoves') }}
                </p>
              </div>
              <p
                v-if="tiles[open]!.illegal.length"
                class="text-[13px] font-medium text-error"
              >
                {{ t('team.illegal', { moves: tiles[open]!.illegal.join(', ') }) }}
              </p>
              <div class="flex gap-2">
                <UButton
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  class="min-h-11 flex-1 justify-center"
                  :aria-label="t('team.edit', { name: tiles[open]!.m.species })"
                  @click="editing = open"
                >
                  {{ t('team.editShort') }}
                </UButton>
                <UButton
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-clipboard-paste"
                  class="min-h-11 flex-1 justify-center"
                  :aria-label="t('team.paste', { name: tiles[open]!.m.species })"
                  @click="openImport(open)"
                >
                  {{ t('team.pasteShort') }}
                </UButton>
                <UButton
                  color="error"
                  variant="outline"
                  icon="i-lucide-x"
                  class="min-h-11 flex-1 justify-center"
                  :aria-label="t('team.remove', { name: tiles[open]!.m.species })"
                  @click="team.splice(open, 1)"
                >
                  {{ t('team.removeShort') }}
                </UButton>
              </div>
            </div>
          </template>
        </div>
      </div>
    </template>
  </USlideover>

  <UModal
    v-model:open="importOpen"
    :title="replacing >= 0 ? t('team.paste', { name: team[replacing]?.species }) : t('import.title')"
    :description="t(replacing >= 0 ? 'import.hintOne' : 'import.hint')"
    :close="{ class: 'size-11 justify-center' }"
    @after:leave="refocusLater"
  >
    <template #body>
      <UFormField :label="t(replacing >= 0 ? 'form.species' : 'import.label')">
        <UTextarea
          v-model="paste"
          :rows="12"
          class="w-full font-mono"
          placeholder="Sneasler @ White Herb&#10;Ability: Unburden&#10;EVs: 32 Atk / 32 Spe&#10;Jolly Nature&#10;- Close Combat"
        />
      </UFormField>
      <p
        v-if="importNote"
        class="mt-2 text-sm text-warning"
        role="status"
      >
        {{ importNote }}
      </p>
    </template>
    <template #footer>
      <UButton
        v-if="replacing >= 0"
        block
        class="min-h-11"
        :disabled="!paste.trim()"
        @click="pastePokemon"
      >
        {{ t('import.replaceOne', { name: team[replacing]?.species }) }}
      </UButton>
      <div
        v-else-if="team.length"
        class="flex w-full gap-2"
      >
        <UButton
          class="min-h-11 flex-1 justify-center"
          :disabled="!paste.trim() || team.length >= 6"
          @click="pastePokemon"
        >
          {{ t('import.add') }}
        </UButton>
        <UButton
          color="neutral"
          variant="outline"
          class="min-h-11 flex-1 justify-center"
          :disabled="!paste.trim()"
          @click="confirmImport"
        >
          {{ t('import.replaceTeam') }}
        </UButton>
      </div>
      <UButton
        v-else
        block
        class="min-h-11"
        :disabled="!paste.trim()"
        @click="confirmImport"
      >
        {{ t('import.confirm') }}
      </UButton>
    </template>
  </UModal>
</template>

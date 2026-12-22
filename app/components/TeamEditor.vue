<script setup lang="ts">
import { toID } from '@smogon/calc'
import { SPECIES, battleForme, emptyMember, illegalMoves, typesOf } from '~~/shared/dex'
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
const sprites = `${useRuntimeConfig().app.baseURL}sprites/`

function baseSprite(event: Event, species: string) {
  const img = event.target as HTMLImageElement
  const base = `${sprites}${toID(species)}.png`
  if (!img.src.endsWith(base)) img.src = base
}

const editing = ref(-1)
const editOpen = computed({ get: () => editing.value >= 0, set: (open) => { if (!open) editing.value = -1 } })

function add() {
  const free = SPECIES.find(s => !team.value.some(m => m.species === s))
  if (!free) return
  team.value.push(emptyMember(free))
  editing.value = team.value.length - 1
}

const importOpen = ref(false)
const paste = ref('')
const importNote = ref('')

function runImport(text: string) {
  const { members, unknown } = parseTeam(text)
  importNote.value = members.length
    ? (unknown.length ? t('import.unknown', { names: unknown.join(', ') }) : '')
    : t('import.none')
  if (!members.length) return false
  team.value = members
  return true
}

function confirmImport() {
  if (runImport(paste.value) && !importNote.value) importOpen.value = false
}
</script>

<template>
  <section class="space-y-3">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="text-lg font-semibold">
        {{ t('team.heading') }}
      </h2>
      <div class="flex flex-wrap gap-2">
        <UButton
          icon="i-lucide-plus"
          :disabled="team.length >= 6"
          @click="add"
        >
          {{ t('team.add') }}
        </UButton>
        <UButton
          color="neutral"
          variant="subtle"
          icon="i-lucide-clipboard-paste"
          @click="importOpen = true"
        >
          {{ t('team.import') }}
        </UButton>
        <UButton
          v-if="!team.length"
          color="neutral"
          variant="subtle"
          icon="i-lucide-sparkles"
          @click="runImport(EXAMPLE)"
        >
          {{ t('team.example') }}
        </UButton>
        <UButton
          v-else
          color="neutral"
          variant="ghost"
          icon="i-lucide-trash-2"
          @click="team = []"
        >
          {{ t('team.clear') }}
        </UButton>
      </div>
    </div>

    <p
      v-if="!team.length"
      class="rounded-lg border border-dashed border-default p-6 text-center text-sm text-muted"
    >
      {{ t('team.empty') }}
    </p>

    <ul class="grid gap-2 sm:grid-cols-2">
      <li
        v-for="(m, i) in team"
        :key="i"
        class="flex items-start gap-2 rounded-lg border border-default bg-elevated/40 p-3"
      >
        <!-- A few new Megas have no sprite yet: they show their base form's. -->
        <img
          :src="`${sprites}${toID(battleForme(m.species, m.item))}.png`"
          alt=""
          width="48"
          height="48"
          loading="lazy"
          class="size-12 shrink-0 object-contain [image-rendering:pixelated]"
          @error="baseSprite($event, m.species)"
        >
        <button
          type="button"
          class="min-w-0 flex-1 space-y-1 text-left"
          :aria-label="t('team.edit', { name: m.species })"
          @click="editing = i"
        >
          <span class="block truncate font-medium">{{ battleForme(m.species, m.item) }}</span>
          <span class="flex flex-wrap gap-1">
            <TypeBadge
              v-for="type in typesOf(battleForme(m.species, m.item))"
              :key="type"
              :type="type"
            />
          </span>
          <span class="block truncate text-xs text-muted">{{ m.item || t('team.noItem') }} · {{ m.ability }}</span>
          <span class="block text-xs text-dimmed">{{ m.moves.join(' · ') || t('team.noMoves') }}</span>
          <span
            v-if="illegalMoves(m).length"
            class="block text-xs font-medium text-error"
          >{{ t('team.illegal', { moves: illegalMoves(m).join(', ') }) }}</span>
        </button>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-x"
          :aria-label="t('team.remove', { name: m.species })"
          @click="team.splice(i, 1)"
        />
      </li>
    </ul>

    <UModal
      v-model:open="editOpen"
      :title="team[editing]?.species"
      :description="t('form.legality')"
    >
      <template #body>
        <MemberForm
          v-if="team[editing]"
          :member="team[editing]!"
        />
      </template>
      <template #footer>
        <UButton
          block
          @click="editing = -1"
        >
          {{ t('form.done') }}
        </UButton>
      </template>
    </UModal>

    <UModal
      v-model:open="importOpen"
      :title="t('import.title')"
      :description="t('import.hint')"
    >
      <template #body>
        <UFormField :label="t('import.label')">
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
          block
          :disabled="!paste.trim()"
          @click="confirmImport"
        >
          {{ t('import.confirm') }}
        </UButton>
      </template>
    </UModal>
  </section>
</template>

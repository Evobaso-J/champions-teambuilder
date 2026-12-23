<script setup lang="ts">
import { battleForme } from '~~/shared/dex'

const { t } = useI18n()
const team = useTeam()
const { roles } = useAnalysis()

const missing = computed(() => roles.value.filter(r => !r.members.length))
const present = computed(() => roles.value.filter(r => r.members.length))
/** The forme to draw for a member a role names by species. */
function forme(species: string) {
  const m = team.value.find(x => x.species === species)
  return m ? battleForme(m.species, m.item) : species
}
</script>

<template>
  <div class="space-y-3">
    <ScreenHead
      :title="t('nav.roles')"
      :verdict="missing.length
        ? t('roles.verdict', { names: missing.map(r => shortRole(t(`roles.${r.id}`))).join(', ') })
        : t('roles.verdictNone')"
      :count="`${missing.length} / ${roles.length}`"
      :bad="missing.length > 0"
    />

    <template v-if="missing.length">
      <h3 class="text-xs font-semibold uppercase tracking-wider text-error">
        {{ t('roles.missingTitle', { n: missing.length }) }}
      </h3>
      <ul class="space-y-1.5">
        <li
          v-for="role in missing"
          :key="role.id"
          class="flex min-h-11 items-center gap-2.5 rounded-lg border border-dashed border-error bg-error/10 px-3 py-2"
        >
          <UIcon
            name="i-lucide-x"
            class="size-[18px] shrink-0 text-error"
          />
          <span class="flex-1 font-semibold">{{ t(`roles.${role.id}`) }}</span>
          <span class="text-xs font-semibold text-error">{{ t('roles.missing') }}</span>
        </li>
      </ul>
    </template>

    <template v-if="present.length">
      <h3 class="pt-2 text-xs font-semibold uppercase tracking-wider text-success">
        {{ t('roles.presentTitle', { n: present.length }) }}
      </h3>
      <ul class="space-y-1.5">
        <li
          v-for="role in present"
          :key="role.id"
          class="flex items-start gap-2.5 rounded-lg border border-default px-3 py-2.5"
        >
          <UIcon
            name="i-lucide-check"
            class="mt-px size-[18px] shrink-0 text-success"
          />
          <div class="min-w-0 flex-1 space-y-1.5">
            <p class="flex justify-between gap-2">
              <span class="font-semibold">{{ t(`roles.${role.id}`) }}</span>
              <span class="text-xs tabular-nums text-toned">{{ t('roles.count', { n: role.members.length, total: team.length }) }}</span>
            </p>
            <ul class="flex flex-wrap gap-1">
              <li
                v-for="name in role.members"
                :key="name"
                class="flex items-center gap-1 rounded-md border border-default bg-elevated/50 py-0.5 pl-0.5 pr-2 text-xs"
              >
                <PokemonSprite
                  :species="forme(name)"
                  class="size-6"
                />
                {{ name }}
              </li>
            </ul>
          </div>
        </li>
      </ul>
    </template>

    <p class="text-xs text-muted">
      {{ t('roles.intro') }}
    </p>
  </div>
</template>

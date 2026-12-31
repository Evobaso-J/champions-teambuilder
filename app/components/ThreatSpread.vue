<script setup lang="ts">
import type { Threat } from '~~/shared/dex'

/** A threat's nature and stat points, to read and to change: every screen then counts with the ones set here. */
const props = defineProps<{ threat: Threat }>()
const { t } = useI18n()
const { spreads, tryThreat } = useAnalysis()
const open = ref(false)
const id = useId()
const edited = computed(() => props.threat.spreadShare === undefined)

function toggle() {
  open.value = !open.value
  if (open.value) tryThreat(props.threat.name)
}
function restore() {
  // Taken away and not reset: the editor then starts again from the most common spread.
  // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
  delete spreads.value[props.threat.name]
  open.value = false
}
</script>

<template>
  <div class="space-y-2">
    <p class="text-[13px] leading-[18px] text-toned">
      {{ t(edited ? 'threats.buildEdited' : 'threats.build', { nature: threat.nature, spread: spreadText(threat.spread, s => t(`stat.${s}`)), share: threat.spreadShare }) }}
    </p>
    <div class="flex gap-2">
      <UButton
        color="neutral"
        variant="outline"
        icon="i-lucide-sliders-horizontal"
        class="min-h-11 flex-1 justify-center"
        :aria-expanded="open"
        :aria-controls="id"
        @click="toggle"
      >
        {{ t(open ? 'threats.editDone' : 'threats.editSpread') }}
      </UButton>
      <UButton
        v-if="edited"
        color="neutral"
        variant="outline"
        icon="i-lucide-undo-2"
        class="min-h-11 flex-1 justify-center"
        @click="restore"
      >
        {{ t('threats.restore') }}
      </UButton>
    </div>
    <div
      v-if="open && spreads[threat.name]"
      :id="id"
    >
      <MemberSpread :member="spreads[threat.name]!" />
    </div>
  </div>
</template>

<script setup lang="ts">
const { t } = useI18n()
const team = useTeam()
const { advising } = useReport()
// Asked here and not in the sheet's body: what Claude wrote stays when the sheet closes.
const { text, pending, error, appKey, ask } = useAdvice()
// Not deep: an edit keeps the advice it was asked for, another team (emptied, imported) does not.
watch(team, () => {
  text.value = ''
  error.value = ''
})
</script>

<template>
  <USlideover
    v-model:open="advising"
    side="bottom"
    :title="t('advice.heading')"
    :description="t('advice.intro')"
    :close="{ class: 'size-11 justify-center' }"
    :ui="SHEET"
    @after:leave="refocusLater"
  >
    <template #body>
      <div class="space-y-2.5">
        <UFormField
          v-if="error === 'key'"
          :label="t('advice.key')"
          :error="t('advice.keyHint')"
        >
          <UInput
            v-model="appKey"
            type="password"
            autocomplete="off"
            size="xl"
            class="w-full"
            :ui="{ base: 'min-h-11' }"
          />
        </UFormField>
        <UButton
          block
          icon="i-lucide-sparkles"
          class="min-h-11"
          :loading="pending"
          @click="ask(team)"
        >
          {{ text ? t('advice.again') : t('advice.ask') }}
        </UButton>
        <p
          v-if="error === 'unavailable' || error === 'failed'"
          class="text-sm text-error"
          role="alert"
        >
          {{ t(`advice.${error}`) }}
        </p>
        <p
          v-if="text"
          aria-live="polite"
          class="whitespace-pre-line rounded-lg border border-default bg-elevated/50 p-3 text-sm leading-relaxed"
        >
          {{ text }}
        </p>
        <p class="text-xs text-muted">
          {{ t('advice.disclaimer') }}
        </p>
      </div>
    </template>
  </USlideover>
</template>

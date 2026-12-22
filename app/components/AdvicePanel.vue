<script setup lang="ts">
const { t } = useI18n()
const team = useTeam()
const { text, pending, error, appKey, ask } = useAdvice()
</script>

<template>
  <section class="space-y-3">
    <h2 class="text-lg font-semibold">
      {{ t('advice.heading') }}
    </h2>
    <p class="text-sm text-muted">
      {{ t('advice.intro') }}
    </p>
    <UFormField
      v-if="error === 'key'"
      :label="t('advice.key')"
      :error="t('advice.keyHint')"
    >
      <UInput
        v-model="appKey"
        type="password"
        autocomplete="off"
        class="w-full"
      />
    </UFormField>
    <UButton
      icon="i-lucide-sparkles"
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
    <div
      v-if="text"
      aria-live="polite"
      class="space-y-2"
    >
      <p class="whitespace-pre-line rounded-lg border border-default bg-elevated/40 p-4 text-sm leading-relaxed">
        {{ text }}
      </p>
      <p class="text-xs text-dimmed">
        {{ t('advice.disclaimer') }}
      </p>
    </div>
  </section>
</template>

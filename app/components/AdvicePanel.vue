<script setup lang="ts">
const { t } = useI18n()
const team = useTeam()
const { text, pending, error, appKey, ask } = useAdvice()
</script>

<template>
  <section
    aria-labelledby="advice-heading"
    class="scroll-mt-3 space-y-2.5 rounded-lg border border-default bg-elevated/50 p-3"
  >
    <div>
      <h2
        id="advice-heading"
        class="font-semibold"
      >
        {{ t('advice.heading') }}
      </h2>
      <p class="text-[13px] leading-[18px] text-toned">
        {{ t('advice.intro') }}
      </p>
    </div>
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
      class="whitespace-pre-line rounded-lg border border-default bg-default p-3 text-sm leading-relaxed"
    >
      {{ text }}
    </p>
    <p class="text-xs text-muted">
      {{ t('advice.disclaimer') }}
    </p>
  </section>
</template>

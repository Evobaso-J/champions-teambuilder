<script setup lang="ts">
const { t } = useI18n()
const { roles } = useAnalysis()
</script>

<template>
  <div class="space-y-3">
    <p class="text-sm text-muted">
      {{ t('roles.intro') }}
    </p>
    <ul class="divide-y divide-default">
      <li
        v-for="role in roles"
        :key="role.id"
        class="flex items-start gap-3 py-2"
      >
        <UIcon
          :name="role.members.length ? 'i-lucide-check' : 'i-lucide-minus'"
          class="mt-0.5 size-5 shrink-0"
          :class="role.members.length ? 'text-success' : 'text-dimmed'"
        />
        <div class="min-w-0">
          <p class="font-medium">
            {{ t(`roles.${role.id}`) }}
          </p>
          <p class="text-sm text-muted">
            {{ role.members.join(', ') || t('roles.missing') }}
          </p>
        </div>
      </li>
    </ul>
  </div>
</template>

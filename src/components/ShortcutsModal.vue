<script setup lang="ts">
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { t } from '../i18n'

defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()
</script>

<template>
  <LiquidGlassSheet
    :open="open"
    :eyebrow="t.extras.shortcutsEyebrow"
    :title="t.extras.shortcutsTitle"
    :subtitle="t.extras.shortcutsSubtitle"
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <dl class="divide-y divide-[var(--border-subtle)] text-sm">
      <div class="py-3 flex items-center justify-between gap-4">
        <dt class="text-[var(--ink-secondary)]">{{ t.extras.shortcutSearch }}</dt>
        <dd class="flex items-center gap-1">
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            /
          </kbd>
          <span class="text-xs text-[var(--ink-muted)]">{{ t.extras.or }}</span>
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            ⌘K
          </kbd>
        </dd>
      </div>

      <div class="py-3 flex items-center justify-between gap-4">
        <dt class="text-[var(--ink-secondary)]">{{ t.extras.shortcutPattern }}</dt>
        <dd>
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            P
          </kbd>
        </dd>
      </div>

      <div class="py-3 flex items-center justify-between gap-4">
        <dt class="text-[var(--ink-secondary)]">{{ t.extras.shortcutExtensions }}</dt>
        <dd>
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            E
          </kbd>
        </dd>
      </div>

      <div class="py-3 flex items-center justify-between gap-4">
        <dt class="text-[var(--ink-secondary)]">{{ t.extras.shortcutShortlist }}</dt>
        <dd>
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            S
          </kbd>
        </dd>
      </div>

      <div class="py-3 flex items-center justify-between gap-4">
        <dt class="text-[var(--ink-secondary)]">{{ t.extras.shortcutHelp }}</dt>
        <dd>
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            ?
          </kbd>
        </dd>
      </div>

      <div class="py-3 flex items-center justify-between gap-4">
        <dt class="text-[var(--ink-secondary)]">{{ t.extras.shortcutClose }}</dt>
        <dd>
          <kbd
            class="px-2 py-1 rounded-lg bg-[var(--bg-muted)] border border-[var(--border-strong)] font-mono text-xs text-[var(--ink-primary)]"
          >
            Esc
          </kbd>
        </dd>
      </div>
    </dl>
  </LiquidGlassSheet>
</template>

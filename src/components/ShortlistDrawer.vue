<script setup lang="ts">
import { ref } from 'vue'
import { Check, Copy, Download, ExternalLink, Trash2 } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import type { DomainResult } from '../engine/scanner'
import { activeCurrency, convertFromUsd, formatPrice } from '../lib/currency'
import { t } from '../i18n'

const props = defineProps<{
  open: boolean
  items: DomainResult[]
}>()

const emit = defineEmits<{
  close: []
  remove: [domain: string]
  clearAll: []
  inspect: [item: DomainResult]
}>()

const copiedMd = ref(false)

function exportCsv(): void {
  const cur = activeCurrency.value
  const rows = [
    ['Domain', 'Status', `Wholesale_${cur}`, 'Score', 'VerifiedVia'].join(','),
    ...props.items.map((item) =>
      [
        item.domain,
        item.status,
        convertFromUsd(item.wholesaleUsd, cur).toFixed(cur === 'JPY' ? 0 : 2),
        item.score,
        item.source,
      ].join(','),
    ),
  ]
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'solis-shortlist.csv'
  a.click()
  URL.revokeObjectURL(url)
}

async function copyMarkdown(): Promise<void> {
  const md = [
    '| Domain | Status | Est. Wholesale | Score |',
    '| :--- | :--- | ---: | ---: |',
    ...props.items.map(
      (i) =>
        `| \`${i.domain}\` | ${i.status} | ${formatPrice(i.wholesaleUsd)}/yr | ${i.score}/100 |`,
    ),
  ].join('\n')
  try {
    await navigator.clipboard.writeText(md)
    copiedMd.value = true
    window.setTimeout(() => {
      copiedMd.value = false
    }, 1600)
  } catch {
    /* Clipboard unavailable. */
  }
}
</script>

<template>
  <LiquidGlassSheet
    :open="open"
    mode="drawer"
    eyebrow="SHORTLIST"
    :title="t.shortlist.title"
    :subtitle="t.shortlist.subtitle"
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div v-if="items.length === 0" class="py-12 text-center space-y-2">
      <p class="text-sm font-semibold text-[var(--ink-primary)]">{{ t.shortlist.emptyTitle }}</p>
      <p class="text-xs text-[var(--ink-muted)] max-w-[260px] mx-auto leading-relaxed">
        {{ t.shortlist.emptySubtitle }}
      </p>
    </div>

    <div v-else class="space-y-2">
      <div
        v-for="item in items"
        :key="item.domain"
        class="p-3.5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-2"
      >
        <button
          type="button"
          class="min-w-0 flex-1 text-left cursor-pointer"
          @click="emit('inspect', item)"
        >
          <p class="text-sm font-bold text-[var(--ink-primary)] truncate">
            {{ item.stem }}<span class="font-mono text-[var(--accent-solar)]">.{{ item.tld }}</span>
          </p>
          <p class="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums mt-0.5">
            {{ formatPrice(item.wholesaleUsd) }}{{ t.results.perYear }} · {{ item.status }}
          </p>
        </button>

        <div class="flex items-center gap-1.5 shrink-0">
          <a
            :href="`https://domains.cloudflare.com/?domain=${encodeURIComponent(item.domain)}`"
            target="_blank"
            rel="noopener noreferrer"
            class="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--accent-solar)] hover:bg-[var(--bg-hover)] transition-colors"
            :aria-label="t.results.registerAtCloudflare"
          >
            <ExternalLink class="w-4 h-4" />
          </a>
          <button
            type="button"
            class="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--status-taken-ink)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
            :aria-label="t.shortlist.remove"
            @click="emit('remove', item.domain)"
          >
            <Trash2 class="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>

    <template v-if="items.length > 0" #footer>
      <div class="space-y-2">
        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="h-10 px-3 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-92 transition-opacity cursor-pointer"
            @click="exportCsv"
          >
            <Download class="w-3.5 h-3.5" />
            {{ t.shortlist.exportCsv }}
          </button>
          <button
            type="button"
            class="h-10 px-3 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-hover)] cursor-pointer"
            @click="copyMarkdown"
          >
            <Check v-if="copiedMd" class="w-3.5 h-3.5 text-[var(--status-avail-ink)]" />
            <Copy v-else class="w-3.5 h-3.5" />
            {{ copiedMd ? t.results.copied : t.shortlist.exportMarkdown }}
          </button>
        </div>
        <button
          type="button"
          class="w-full h-9 rounded-xl text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--status-taken-ink)] transition-colors cursor-pointer"
          @click="emit('clearAll')"
        >
          {{ t.shortlist.clearAll }}
        </button>
      </div>
    </template>
  </LiquidGlassSheet>
</template>

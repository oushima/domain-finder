<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Check, Copy, Download, ExternalLink, FileJson, Trash2, Undo2 } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import MotionStateButton from './MotionStateButton.vue'
import type { DomainResult } from '../engine/scanner'
import { fmt, t } from '../i18n'
import { activeCurrency, convertFromUsd, formatPrice } from '../lib/currency'
import { MOTION, prefersReducedMotion, springTo } from '../lib/motion'

const props = defineProps<{
  open: boolean
  items: DomainResult[]
}>()

const emit = defineEmits<{
  close: []
  remove: [domain: string]
  updateNote: [domain: string, note: string]
  clearAll: []
  restoreAll: [items: DomainResult[]]
  inspect: [item: DomainResult]
}>()

const copiedMd = ref(false)
const clearedSnapshot = ref<DomainResult[] | null>(null)
const undoRendered = ref(false)
const undoBannerRef = ref<HTMLDivElement | null>(null)

function handleClearAll(): void {
  if (props.items.length === 0) return
  clearedSnapshot.value = props.items.map((item) => ({ ...item }))
  emit('clearAll')
}

function handleUndoClear(): void {
  if (!clearedSnapshot.value) return
  const restored = clearedSnapshot.value
  clearedSnapshot.value = null
  emit('restoreAll', restored)
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      clearedSnapshot.value = null
      undoRendered.value = false
    }
  },
)

watch(clearedSnapshot, async (val) => {
  if (val) {
    undoRendered.value = true
    await nextTick()
    if (undoBannerRef.value && !prefersReducedMotion()) {
      const h = undoBannerRef.value.scrollHeight
      springTo(undoBannerRef.value, { height: ['0px', `${h}px`], opacity: [0, 1] }, MOTION.crisp)
    }
  } else if (undoBannerRef.value && undoRendered.value) {
    if (!prefersReducedMotion()) {
      const h = undoBannerRef.value.offsetHeight
      const ctrl = springTo(
        undoBannerRef.value,
        { height: [`${h}px`, '0px'], opacity: [1, 0] },
        MOTION.snappy,
      )
      await ctrl?.finished
    }
    if (!clearedSnapshot.value) undoRendered.value = false
  }
})

const totalAnnualUsd = computed(() =>
  props.items.reduce((sum, item) => sum + (item.wholesaleUsd || 0), 0),
)

function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function exportCsv(): void {
  const cur = activeCurrency.value
  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`
  const rows = [
    ['Domain', 'Status', `Wholesale_${cur}`, 'Score', 'VerifiedVia', 'Note'].join(','),
    ...props.items.map((item) =>
      [
        item.domain,
        item.status,
        convertFromUsd(item.wholesaleUsd, cur).toFixed(cur === 'JPY' ? 0 : 2),
        item.score,
        item.source,
        escapeCsv(item.note ?? ''),
      ].join(','),
    ),
  ]
  downloadFile('solis-shortlist.csv', rows.join('\n'), 'text/csv;charset=utf-8')
}

function exportJson(): void {
  const cur = activeCurrency.value
  const payload = props.items.map((item) => ({
    domain: item.domain,
    status: item.status,
    currency: cur,
    estimatedAnnualPrice: Number(convertFromUsd(item.wholesaleUsd, cur).toFixed(2)),
    score: item.score,
    source: item.source,
    note: item.note || undefined,
  }))
  downloadFile(
    'solis-shortlist.json',
    JSON.stringify(payload, null, 2),
    'application/json;charset=utf-8',
  )
}

async function copyMarkdown(): Promise<void> {
  const md = [
    '| Domain | Status | Est. Wholesale | Score | Note |',
    '| :--- | :--- | ---: | ---: | :--- |',
    ...props.items.map(
      (i) =>
        `| \`${i.domain}\` | ${i.status} | ${formatPrice(i.wholesaleUsd)}/yr | ${i.score}/100 | ${(i.note ?? '').replace(/\|/g, '/')} |`,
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
    :eyebrow="t.shortlist.eyebrow"
    :title="t.shortlist.title"
    :subtitle="t.shortlist.subtitle"
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div v-if="undoRendered" ref="undoBannerRef" class="overflow-hidden mb-3">
      <div
        class="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/85 flex items-center justify-between gap-2.5"
      >
        <span class="text-xs font-medium text-[var(--ink-secondary)]">
          {{ t.shortlist.clearedNotice }}
        </span>
        <button
          type="button"
          class="h-8 px-3 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          @click="handleUndoClear"
        >
          <Undo2 class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
          <span>{{ t.filters.undo }}</span>
        </button>
      </div>
    </div>

    <div v-if="items.length === 0" class="py-12 text-center space-y-2">
      <p class="text-sm font-semibold text-[var(--ink-primary)]">{{ t.shortlist.emptyTitle }}</p>
      <p class="text-xs text-[var(--ink-muted)] max-w-[260px] mx-auto leading-relaxed">
        {{ t.shortlist.emptySubtitle }}
      </p>
    </div>

    <div v-else class="space-y-3">
      <!-- Total annual estimate banner -->
      <div
        class="px-4 py-3 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
      >
        <span class="text-xs font-medium text-[var(--ink-secondary)]">
          {{ fmt(t.shortlist.totalAnnual, { n: items.length }) }}
        </span>
        <span class="font-mono text-sm font-bold text-[var(--ink-primary)] tabular-nums">
          {{ formatPrice(totalAnnualUsd)
          }}<span class="text-xs font-normal text-[var(--ink-muted)]">{{ t.results.perYear }}</span>
        </span>
      </div>

      <!-- Saved domain cards with live status & persistent personal note -->
      <div
        v-for="item in items"
        :key="item.domain"
        class="p-3.5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            class="min-w-0 flex-1 text-left cursor-pointer"
            @click="emit('inspect', item)"
          >
            <div class="flex items-center gap-2 min-w-0">
              <p class="text-sm font-bold text-[var(--ink-primary)] truncate">
                {{ item.stem
                }}<span class="font-mono text-[var(--accent-solar)]">.{{ item.tld }}</span>
              </p>
              <span
                class="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0"
                :class="
                  item.status === 'available'
                    ? 'bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)]'
                    : item.status === 'taken'
                      ? 'bg-[var(--status-taken-bg)] text-[var(--status-taken-ink)]'
                      : 'bg-[var(--status-check-bg)] text-[var(--status-check-ink)]'
                "
              >
                {{
                  item.status === 'available'
                    ? t.results.statusAvailable
                    : item.status === 'taken'
                      ? t.results.statusTaken
                      : t.results.statusChecking
                }}
              </span>
            </div>
            <p class="font-mono text-xs text-[var(--ink-muted)] tabular-nums mt-0.5">
              {{ formatPrice(item.wholesaleUsd) }}{{ t.results.perYear }} ·
              {{ t.results.scoreLabel }} {{ item.score }}/100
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

        <input
          :value="item.note ?? ''"
          type="text"
          maxlength="120"
          :placeholder="t.shortlist.notePlaceholder"
          class="w-full h-9 px-3 rounded-xl bg-[var(--bg-muted)]/70 border border-transparent focus:border-[var(--border-focus)] focus:bg-[var(--bg-elevated)] text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
          @input="emit('updateNote', item.domain, ($event.target as HTMLInputElement).value)"
        />
      </div>
    </div>

    <template v-if="items.length > 0" #footer>
      <div class="space-y-2">
        <div class="grid grid-cols-3 gap-2">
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
            @click="exportJson"
          >
            <FileJson class="w-3.5 h-3.5" />
            {{ t.shortlist.exportJson }}
          </button>
          <MotionStateButton
            :active="copiedMd"
            button-class="h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center transition-colors cursor-pointer"
            :class="
              copiedMd
                ? 'border-[var(--status-avail-border)] bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
            "
            @click="copyMarkdown"
          >
            <template #idle>
              <Copy class="w-3.5 h-3.5 shrink-0" />
              <span>{{ t.shortlist.exportMarkdown }}</span>
            </template>
            <template #active>
              <Check class="w-3.5 h-3.5 shrink-0" />
              <span>{{ t.results.copied }}</span>
            </template>
          </MotionStateButton>
        </div>
        <button
          type="button"
          class="w-full h-9 rounded-xl text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--status-taken-ink)] transition-colors cursor-pointer"
          @click="handleClearAll"
        >
          {{ t.shortlist.clearAll }}
        </button>
      </div>
    </template>
  </LiquidGlassSheet>
</template>

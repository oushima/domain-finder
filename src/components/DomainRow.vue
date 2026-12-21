<script setup lang="ts">
import { onMounted, ref, watch } from 'vue'
import { Check, Copy, Heart, Info } from '@lucide/vue'
import MotionStateButton from './MotionStateButton.vue'
import type { DomainResult } from '../engine/scanner'
import { formatPrice } from '../lib/currency'
import { t } from '../i18n'
import { MOTION, springTo } from '../lib/motion'

const props = defineProps<{
  item: DomainResult
  index: number
  saved: boolean
}>()

const emit = defineEmits<{
  toggleSave: [item: DomainResult]
  inspect: [item: DomainResult]
}>()

const rowRef = ref<HTMLDivElement | null>(null)
const pillTextRef = ref<HTMLSpanElement | null>(null)
const barRef = ref<HTMLDivElement | null>(null)
const copied = ref(false)

onMounted(() => {
  if (rowRef.value && props.index < 14) {
    // Subtle positional glide only on visible top rows — keeps 250+ live rows at locked 60fps
    springTo(rowRef.value, { y: [5, 0] }, MOTION.snappy)
  }
})

watch(
  () => props.item.status,
  (next, prev) => {
    if (next === prev) return
    if (pillTextRef.value) {
      springTo(pillTextRef.value, { y: [6, 0], scale: [0.94, 1] }, MOTION.snappy)
    }
    if (next === 'available' && barRef.value) {
      springTo(barRef.value, { scaleY: [0, 1] }, MOTION.crisp)
    }
  },
)

function onHeartClick(e: MouseEvent): void {
  const icon = (e.currentTarget as HTMLElement)?.querySelector('svg')
  if (icon) springTo(icon, { scale: [1, 1.28, 1] }, MOTION.heart)
  emit('toggleSave', props.item)
}

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(props.item.domain)
    copied.value = true
    window.setTimeout(() => {
      copied.value = false
    }, 1400)
  } catch {
    /* Clipboard unavailable. */
  }
}

const sourceBadge = () => {
  const s = props.item.source.split('+')[0]
  if (s === 'rdap') return t.value.results.sourceRdap
  if (s === 'whois') return t.value.results.sourceWhois
  if (s === 'dns') return t.value.results.sourceDns
  return ''
}

const sourceTitle = () => {
  const s = props.item.source.split('+')[0]
  const tip =
    s === 'rdap'
      ? t.value.results.sourceTipRdap
      : s === 'whois'
        ? t.value.results.sourceTipWhois
        : s === 'dns'
          ? t.value.results.sourceTipDns
          : ''
  if (!tip) return ''
  return props.item.source.includes('+cache') ? `${tip} · ${t.value.results.sourceTipCached}` : tip
}
</script>

<template>
  <div
    ref="rowRef"
    class="domain-row-cv relative min-h-[66px] px-4 py-3 hover:bg-[var(--bg-hover)]/55 transition-colors flex flex-col sm:grid sm:grid-cols-[1fr_auto_auto_auto_auto] sm:items-center gap-2 sm:gap-3"
  >
    <!-- Available vertical accent bar -->
    <div
      v-if="item.status === 'available'"
      ref="barRef"
      aria-hidden="true"
      class="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-[var(--status-avail-ink)] origin-center"
    />

    <!-- Domain + reasons -->
    <div class="min-w-0 flex items-center justify-between gap-2 sm:block">
      <button
        type="button"
        class="min-w-0 text-left block max-w-full cursor-pointer"
        @click="emit('inspect', item)"
      >
        <p class="text-base font-bold tracking-tight truncate">
          <span
            :class="
              item.status === 'taken' ? 'text-[var(--ink-secondary)]' : 'text-[var(--ink-primary)]'
            "
          >
            {{ item.stem }}
          </span>
          <span
            class="font-mono font-semibold"
            :class="
              item.status === 'taken' ? 'text-[var(--ink-muted)]' : 'text-[var(--accent-solar)]'
            "
          >
            .{{ item.tld }}
          </span>
        </p>
        <p class="text-xs text-[var(--ink-muted)] truncate mt-0.5 flex items-center gap-1.5">
          <span
            v-if="item.language"
            class="px-1.5 py-[1px] rounded bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono text-[10px] uppercase text-[var(--ink-secondary)] shrink-0"
          >
            {{ item.language }}
          </span>
          <span class="truncate">{{
            item.definitionSummary || item.reasons.map((r) => t.reasons[r]).join(' · ')
          }}</span>
        </p>
      </button>

      <!-- Mobile price on row 1 -->
      <span
        v-if="item.status !== 'taken'"
        class="sm:hidden font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums shrink-0"
      >
        {{ formatPrice(item.wholesaleUsd) }}{{ t.results.perYear }}
      </span>
    </div>

    <!-- Verification source micro badge (desktop) -->
    <div class="hidden sm:flex justify-end w-14">
      <span
        v-if="sourceBadge()"
        :title="sourceTitle()"
        class="px-1.5 py-0.5 rounded-md font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)] bg-[var(--bg-muted)] border border-[var(--border-subtle)] cursor-help"
      >
        {{ sourceBadge() }}
      </span>
    </div>

    <!-- Mobile row 2 wrapper / Desktop inline columns -->
    <div class="flex items-center justify-between gap-2 sm:contents">
      <div class="flex items-center gap-2">
        <!-- Fixed-width status pill (zero CLS) -->
        <span
          class="inline-flex items-center justify-center gap-1.5 min-w-[94px] h-7 px-2.5 rounded-full text-xs font-semibold border transition-colors duration-200"
          :class="
            item.status === 'available'
              ? 'bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)] border-[var(--status-avail-border)]'
              : item.status === 'taken'
                ? 'bg-[var(--status-taken-bg)] text-[var(--status-taken-ink)] border-[var(--status-taken-border)]'
                : 'bg-[var(--status-check-bg)] text-[var(--status-check-ink)] border-[var(--status-check-border)]'
          "
        >
          <span
            class="w-1.5 h-1.5 rounded-full shrink-0"
            :class="
              item.status === 'available'
                ? 'bg-[var(--status-avail-ink)]'
                : item.status === 'taken'
                  ? 'bg-[var(--status-taken-ink)]'
                  : 'bg-[var(--status-check-ink)] animate-pulse'
            "
          />
          <span ref="pillTextRef" class="inline-block">
            {{
              item.status === 'available'
                ? t.results.statusAvailable
                : item.status === 'taken'
                  ? t.results.statusTaken
                  : item.status === 'checking'
                    ? t.results.statusChecking
                    : t.results.statusUnknown
            }}
          </span>
        </span>

        <span
          v-if="sourceBadge()"
          :title="sourceTitle()"
          class="sm:hidden px-1.5 py-0.5 rounded-md font-mono text-[10px] uppercase text-[var(--ink-muted)] bg-[var(--bg-muted)] border border-[var(--border-subtle)]"
        >
          {{ sourceBadge() }}
        </span>
      </div>

      <!-- Desktop price stack -->
      <div class="hidden sm:block min-w-[96px] text-right">
        <template v-if="item.status !== 'taken'">
          <p class="font-mono text-sm font-semibold text-[var(--ink-primary)] tabular-nums">
            {{ formatPrice(item.wholesaleUsd)
            }}<span class="text-[11px] font-normal text-[var(--ink-muted)]">{{
              t.results.perYear
            }}</span>
          </p>
          <p class="text-xs text-[var(--ink-muted)] truncate">
            {{ t.results.atCostNote.split('·')[0] }}
          </p>
        </template>
        <p v-else class="font-mono text-xs text-[var(--ink-muted)] tabular-nums">—</p>
      </div>

      <!-- Actions -->
      <div class="flex items-center gap-1.5">
        <MotionStateButton
          :active="copied"
          :aria-label="copied ? t.results.copied : t.results.copyDomain"
          :title="copied ? t.results.copied : t.results.copyDomain"
          button-class="w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer"
          :class="
            copied
              ? 'text-[var(--status-avail-ink)] bg-[var(--status-avail-bg)]'
              : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
          "
          @click="copy"
        >
          <template #idle>
            <Copy class="w-4 h-4 shrink-0" />
          </template>
          <template #active>
            <Check class="w-4 h-4 shrink-0" />
          </template>
        </MotionStateButton>

        <button
          type="button"
          class="w-10 h-10 rounded-xl flex items-center justify-center hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          :aria-label="saved ? t.results.saved : t.results.save"
          @click="onHeartClick"
        >
          <Heart
            class="w-4 h-4 transition-colors"
            :class="
              saved
                ? 'fill-[#EF4444] text-[#EF4444]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            "
          />
        </button>

        <button
          type="button"
          class="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
          :aria-label="t.results.inspect"
          @click="emit('inspect', item)"
        >
          <Info class="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>
</template>

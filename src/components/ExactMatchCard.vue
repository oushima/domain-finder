<script setup lang="ts">
import { ref, watch } from 'vue'
import { Check, Copy, ExternalLink, Heart, Info, Sparkles } from '@lucide/vue'
import MotionStateButton from './MotionStateButton.vue'
import type { DomainResult } from '../engine/scanner'
import { formatPrice } from '../lib/currency'
import { fmt, t } from '../i18n'
import { MOTION, pressSpring, springTo } from '../lib/motion'

const props = defineProps<{
  result: DomainResult
  similarAvailable: DomainResult[]
  savedDomains: Set<string>
}>()

const emit = defineEmits<{
  toggleSave: [result: DomainResult]
  inspect: [result: DomainResult]
}>()

const cardRef = ref<HTMLDivElement | null>(null)
const auraRef = ref<HTMLDivElement | null>(null)
const copied = ref(false)

watch(
  () => props.result.status,
  (next, prev) => {
    if (next === 'available' && prev !== 'available') {
      springTo(cardRef.value, { scale: [0.992, 1] }, MOTION.crisp)
      springTo(auraRef.value, { scale: [0.82, 1], opacity: [0.2, 1] }, MOTION.crisp)
    }
  },
)

async function copyDomain(domain: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(domain)
    copied.value = true
    window.setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    /* Clipboard unavailable. */
  }
}

function cloudflareUrl(domain: string): string {
  return `https://domains.cloudflare.com/?domain=${encodeURIComponent(domain)}`
}

function formatDate(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toISOString().slice(0, 10)
}

function sourceTitle(source: string): string {
  const s = source.split('+')[0]
  const tip =
    s === 'rdap'
      ? t.value.results.sourceTipRdap
      : s === 'whois'
        ? t.value.results.sourceTipWhois
        : s === 'dns'
          ? t.value.results.sourceTipDns
          : ''
  if (!tip) return ''
  return source.includes('+cache') ? `${tip} · ${t.value.results.sourceTipCached}` : tip
}
</script>

<template>
  <section
    ref="cardRef"
    class="relative rounded-[22px] border overflow-hidden transition-colors duration-200"
    :class="
      result.status === 'available'
        ? 'bg-[var(--bg-elevated)] border-[var(--accent-solar)]/45 shadow-sm'
        : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)]'
    "
  >
    <!-- Halftone Sun accent aura when exact match is available -->
    <div
      v-if="result.status === 'available'"
      ref="auraRef"
      aria-hidden="true"
      class="pointer-events-none absolute -top-10 -right-10 w-64 h-64 halftone-corner opacity-50"
    />

    <div class="relative p-5 sm:p-6">
      <!-- Top status strip -->
      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
        <span
          class="inline-flex items-center gap-1.5 h-7 px-3 rounded-full text-xs font-semibold border"
          :class="
            result.status === 'available'
              ? 'bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)] border-[var(--status-avail-border)]'
              : result.status === 'taken'
                ? 'bg-[var(--status-taken-bg)] text-[var(--status-taken-ink)] border-[var(--status-taken-border)]'
                : 'bg-[var(--status-check-bg)] text-[var(--status-check-ink)] border-[var(--status-check-border)]'
          "
        >
          <span
            class="w-1.5 h-1.5 rounded-full"
            :class="
              result.status === 'available'
                ? 'bg-[var(--status-avail-ink)]'
                : result.status === 'taken'
                  ? 'bg-[var(--status-taken-ink)]'
                  : 'bg-[var(--status-check-ink)] animate-pulse'
            "
          />
          {{
            result.status === 'available'
              ? t.results.exactAvailable
              : result.status === 'taken'
                ? t.results.exactTaken
                : t.results.exactChecking
          }}
        </span>

        <div class="flex items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)]">
          <span
            v-if="result.source !== 'pending'"
            :title="sourceTitle(result.source)"
            class="px-2 py-0.5 rounded-md bg-[var(--bg-muted)] border border-[var(--border-subtle)] uppercase cursor-help"
          >
            {{ result.source.split('+')[0] }}
          </span>
          <span class="tabular-nums">{{ t.results.scoreLabel }} {{ result.score }}/100</span>
        </div>
      </div>

      <!-- Main domain + wholesale price row -->
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div class="min-w-0">
          <div class="flex items-baseline gap-1 flex-wrap">
            <h2
              class="text-2xl sm:text-[30px] font-extrabold tracking-[-0.03em] break-all leading-tight"
              :class="
                result.status === 'taken'
                  ? 'text-[var(--ink-secondary)]'
                  : 'text-[var(--ink-primary)]'
              "
            >
              <span>{{ result.stem }}</span>
              <span
                class="font-mono"
                :class="
                  result.status === 'taken'
                    ? 'text-[var(--ink-muted)]'
                    : 'text-[var(--accent-solar)]'
                "
              >
                .{{ result.tld }}
              </span>
            </h2>
          </div>

          <!-- Reason tags or registrar meta -->
          <div class="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
            <template v-if="result.status === 'taken' && (result.registrar || result.expiresAt)">
              <span v-if="result.registrar" class="font-medium">
                {{ t.results.registrarLabel }}: {{ result.registrar }}
              </span>
              <span v-if="result.registrar && result.expiresAt" class="text-[var(--ink-muted)]"
                >·</span
              >
              <span
                v-if="result.expiresAt"
                class="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums"
              >
                {{ t.results.expiresLabel }} {{ formatDate(result.expiresAt) }}
              </span>
            </template>
            <template v-else>
              <span
                v-for="reason in result.reasons"
                :key="reason"
                class="px-2 py-0.5 rounded-md bg-[var(--bg-muted)] text-[11px] text-[var(--ink-secondary)]"
              >
                {{ t.reasons[reason] }}
              </span>
            </template>
          </div>
        </div>

        <!-- Price & CTA column -->
        <div class="flex flex-col sm:items-end gap-2.5 shrink-0">
          <div v-if="result.status !== 'taken'" class="sm:text-right">
            <div class="font-mono text-xl font-bold text-[var(--ink-primary)] tabular-nums">
              {{ formatPrice(result.wholesaleUsd) }}
              <span class="text-xs font-medium text-[var(--ink-muted)]">{{
                t.results.perYear
              }}</span>
            </div>
            <p class="text-[11px] text-[var(--ink-muted)]">
              {{ fmt(t.results.renewsAt, { price: formatPrice(result.renewalUsd) }) }} ·
              {{ t.results.atCostNote }}
            </p>
          </div>

          <div class="flex items-center gap-2 flex-wrap">
            <a
              v-if="result.status === 'available'"
              :href="cloudflareUrl(result.domain)"
              target="_blank"
              rel="noopener noreferrer"
              class="h-10 px-4 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-92 transition-opacity"
              @pointerdown="pressSpring($event.currentTarget as HTMLElement, true)"
              @pointerup="pressSpring($event.currentTarget as HTMLElement, false)"
              @pointerleave="pressSpring($event.currentTarget as HTMLElement, false)"
            >
              <span>{{ t.results.registerAtCloudflare }}</span>
              <ExternalLink class="w-3.5 h-3.5" />
            </a>

            <button
              type="button"
              class="h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              @click="emit('toggleSave', result)"
            >
              <Heart
                class="w-4 h-4 transition-colors"
                :class="
                  savedDomains.has(result.domain)
                    ? 'fill-[#EF4444] text-[#EF4444]'
                    : 'text-[var(--ink-secondary)]'
                "
              />
              <span>{{ savedDomains.has(result.domain) ? t.results.saved : t.results.save }}</span>
            </button>

            <MotionStateButton
              :active="copied"
              :aria-label="copied ? t.results.copied : t.results.copyDomain"
              :title="copied ? t.results.copied : t.results.copyDomain"
              button-class="h-10 w-10 rounded-xl border inline-flex items-center justify-center transition-colors cursor-pointer"
              :class="
                copied
                  ? 'border-[var(--status-avail-border)] bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
              "
              @click="copyDomain(result.domain)"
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
              class="h-10 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              @click="emit('inspect', result)"
            >
              <Info class="w-3.5 h-3.5" />
              <span>{{ t.results.inspect }}</span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Taken? Immediately suggest similar available vibes right below -->
    <div
      v-if="result.status === 'taken' && similarAvailable.length > 0"
      class="px-5 sm:px-6 py-4 bg-[var(--bg-muted)]/60 border-t border-[var(--border-subtle)]"
    >
      <div class="flex items-center gap-1.5 mb-2.5">
        <Sparkles class="w-3.5 h-3.5 text-[var(--accent-solar)] shrink-0" />
        <p class="text-xs font-semibold text-[var(--ink-primary)]">
          {{ t.results.similarVibesTitle }}
        </p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
        <div
          v-for="alt in similarAvailable.slice(0, 4)"
          :key="alt.domain"
          class="group p-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/50 transition-colors flex items-center justify-between gap-2"
        >
          <button
            type="button"
            class="min-w-0 text-left flex-1 cursor-pointer"
            @click="emit('inspect', alt)"
          >
            <span class="block text-sm font-bold text-[var(--ink-primary)] truncate">
              {{ alt.stem }}<span class="font-mono text-[var(--accent-solar)]">.{{ alt.tld }}</span>
            </span>
            <span class="block font-mono text-[11px] text-[var(--ink-muted)] tabular-nums mt-0.5">
              {{ formatPrice(alt.wholesaleUsd) }}{{ t.results.perYear }} ·
              {{ t.reasons[alt.reasons[0] ?? 'similar_tone'] }}
            </span>
          </button>
          <button
            type="button"
            class="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
            :aria-label="t.results.save"
            @click="emit('toggleSave', alt)"
          >
            <Heart
              class="w-4 h-4"
              :class="
                savedDomains.has(alt.domain)
                  ? 'fill-[#EF4444] text-[#EF4444]'
                  : 'text-[var(--ink-muted)] group-hover:text-[var(--ink-primary)]'
              "
            />
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

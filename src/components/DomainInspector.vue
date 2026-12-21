<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BookOpen, ExternalLink, Heart, RefreshCw, Sparkles } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { inspectDomainDeep, type DomainResult } from '../engine/scanner'
import { fmt, t } from '../i18n'
import { formatPrice } from '../lib/currency'
import { lookupWordDefinition, type WordDefinition } from '../lib/definitions'
import { buildHandleSkeleton, probeHandles, type HandleCheckResult } from '../lib/handles'

const props = withDefaults(
  defineProps<{
    domain: DomainResult | null
    saved: boolean
    preferredLanguages?: string[]
  }>(),
  {
    preferredLanguages: () => [],
  },
)

const emit = defineEmits<{
  close: []
  toggleSave: [item: DomainResult]
  exploreSimilar: [stem: string]
  updated: [item: DomainResult]
}>()

const deepLoading = ref(false)
const defLoading = ref(false)
const wordDef = ref<WordDefinition | null>(null)
const handleChecks = ref<HandleCheckResult[]>([])
let inspectAbort: AbortController | null = null
let defAbort: AbortController | null = null
let handleAbort: AbortController | null = null

async function runHandleProbe(stem: string): Promise<void> {
  handleAbort?.abort()
  const controller = new AbortController()
  handleAbort = controller
  handleChecks.value = buildHandleSkeleton(stem)
  try {
    const probed = await probeHandles(stem, controller.signal)
    if (!controller.signal.aborted) {
      handleChecks.value = probed
    }
  } catch {
    /* Keep skeleton state cleanly. */
  }
}

async function runDefinitionLookup(stem: string): Promise<void> {
  defAbort?.abort()
  const controller = new AbortController()
  defAbort = controller
  wordDef.value = null
  defLoading.value = true
  try {
    const found = await lookupWordDefinition(stem, props.preferredLanguages, controller.signal)
    if (!controller.signal.aborted) {
      wordDef.value = found
    }
  } catch {
    if (!controller.signal.aborted) wordDef.value = null
  } finally {
    if (defAbort === controller) defLoading.value = false
  }
}

async function runDeepCheck(target: DomainResult, forceFresh = false): Promise<void> {
  inspectAbort?.abort()
  const controller = new AbortController()
  inspectAbort = controller
  deepLoading.value = true
  try {
    const fresh = await inspectDomainDeep(target, controller.signal, forceFresh)
    if (!controller.signal.aborted) {
      emit('updated', fresh)
    }
  } catch {
    /* Keep existing result cleanly. */
  } finally {
    if (inspectAbort === controller) {
      deepLoading.value = false
    }
  }
}

watch(
  () => props.domain?.domain,
  (dom) => {
    if (dom && props.domain) {
      void runDefinitionLookup(props.domain.stem)
      void runHandleProbe(props.domain.stem)
      // Automatically enrich with deep RDAP + A/MX/TXT DNS on open if not already enriched
      if (!props.domain.mxRecords && !props.domain.dnsRecords && !props.domain.registrar) {
        void runDeepCheck(props.domain, false)
      }
    } else {
      inspectAbort?.abort()
      defAbort?.abort()
      handleAbort?.abort()
      deepLoading.value = false
      defLoading.value = false
      wordDef.value = null
      handleChecks.value = []
    }
  },
)

onBeforeUnmount(() => {
  inspectAbort?.abort()
  defAbort?.abort()
  handleAbort?.abort()
})

function formatDate(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toISOString().slice(0, 10)
}

const domainAgeYears = computed(() => {
  if (!props.domain?.createdAt) return null
  const created = new Date(props.domain.createdAt)
  if (Number.isNaN(created.getTime())) return null
  const years = (Date.now() - created.getTime()) / (365.25 * 24 * 60 * 60 * 1000)
  return years >= 0.5 ? Math.round(years * 10) / 10 : null
})

const hasAnyDns = computed(() => {
  const d = props.domain
  if (!d) return false
  return Boolean(
    d.nameservers?.length || d.dnsRecords?.length || d.mxRecords?.length || d.txtRecords?.length,
  )
})

function cloudflareUrl(domain: string): string {
  return `https://domains.cloudflare.com/?domain=${encodeURIComponent(domain)}`
}

function porkbunUrl(domain: string): string {
  return `https://porkbun.com/checkout/search?q=${encodeURIComponent(domain)}`
}

function icannUrl(domain: string): string {
  return `https://lookup.icann.org/en/lookup?name=${encodeURIComponent(domain)}`
}

function sourceTooltip(source: string): string {
  const base = source.split('+')[0]
  const cached = source.includes('+cache') ? ` (${t.value.inspector.sourceLabel}: cache)` : ''
  const detail =
    base === 'rdap'
      ? t.value.results.sourceTipRdap
      : base === 'whois'
        ? t.value.results.sourceTipWhois
        : base === 'dns'
          ? t.value.results.sourceTipDns
          : ''
  return `${detail}${cached}`.trim()
}
</script>

<template>
  <LiquidGlassSheet
    :open="Boolean(domain)"
    mode="drawer"
    :eyebrow="t.inspector.eyebrow"
    :title="domain ? domain.domain : t.inspector.title"
    :subtitle="
      domain
        ? `${formatPrice(domain.wholesaleUsd)}${t.results.perYear} · ${t.results.atCostNote}`
        : ''
    "
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div v-if="domain" class="space-y-4">
      <!-- Live Dictionary Meaning -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5 min-w-0">
            <BookOpen class="w-3.5 h-3.5 text-[var(--accent-solar)] shrink-0" />
            <p class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
              {{ t.inspector.definitionSection }}
            </p>
          </div>
          <a
            :href="`https://en.wiktionary.org/wiki/${encodeURIComponent(domain.stem)}`"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--ink-muted)] hover:text-[var(--accent-solar)] transition-colors"
          >
            <span>{{ t.inspector.openWiktionary }}</span>
            <ExternalLink class="w-3 h-3" />
          </a>
        </div>

        <div v-if="defLoading" class="flex items-center gap-2 text-xs text-[var(--ink-muted)] py-1">
          <RefreshCw class="w-3.5 h-3.5 animate-spin text-[var(--accent-solar)]" />
          <span>{{ t.inspector.definitionLoading }}</span>
        </div>

        <div v-else-if="wordDef" class="space-y-2">
          <div class="flex flex-wrap items-baseline gap-2">
            <span class="text-sm font-bold text-[var(--ink-primary)]">{{ wordDef.word }}</span>
            <span v-if="wordDef.phonetic" class="font-mono text-xs text-[var(--ink-muted)]">
              {{ wordDef.phonetic }}
            </span>
            <span
              class="px-2 py-0.5 rounded-full bg-[var(--bg-muted)] font-mono text-[10px] font-semibold text-[var(--accent-solar)]"
            >
              {{ wordDef.language }}
            </span>
          </div>

          <ol class="space-y-1.5 text-xs text-[var(--ink-secondary)] leading-relaxed">
            <li v-for="(sense, idx) in wordDef.senses" :key="idx" class="flex items-baseline gap-2">
              <span
                v-if="sense.partOfSpeech"
                class="font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)] shrink-0"
              >
                {{ sense.partOfSpeech }}
              </span>
              <span>{{ sense.definition }}</span>
            </li>
          </ol>

          <div
            v-if="wordDef.synonyms && wordDef.synonyms.length > 0"
            class="flex flex-wrap items-center gap-1.5 pt-1"
          >
            <span
              v-for="syn in wordDef.synonyms"
              :key="syn"
              class="px-2 py-0.5 rounded-full bg-[var(--bg-muted)] text-[11px] text-[var(--ink-secondary)]"
            >
              {{ syn }}
            </span>
          </div>
        </div>

        <p v-else class="text-xs text-[var(--ink-muted)] leading-relaxed">
          {{ t.inspector.definitionNotFound }}
        </p>
      </section>

      <!-- Live Verification Summary -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-3"
      >
        <div class="flex items-center justify-between gap-2">
          <p class="font-mono text-xs uppercase tracking-[0.1em] text-[var(--ink-muted)]">
            {{ t.inspector.verificationSection }}
          </p>
          <button
            type="button"
            :disabled="deepLoading"
            class="h-8 px-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            @click="runDeepCheck(domain, true)"
          >
            <RefreshCw class="w-3 h-3" :class="deepLoading ? 'animate-spin' : ''" />
            <span>{{ t.inspector.recheck }}</span>
          </button>
        </div>

        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.statusLabel }}</dt>
            <dd
              class="font-semibold mt-0.5"
              :class="
                domain.status === 'available'
                  ? 'text-[var(--status-avail-ink)]'
                  : domain.status === 'taken'
                    ? 'text-[var(--status-taken-ink)]'
                    : 'text-[var(--status-check-ink)]'
              "
            >
              {{
                domain.status === 'available'
                  ? t.results.statusAvailable
                  : domain.status === 'taken'
                    ? t.results.statusTaken
                    : t.results.statusChecking
              }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.sourceLabel }}</dt>
            <dd
              class="font-mono text-xs uppercase text-[var(--ink-primary)] mt-1 cursor-help"
              :title="sourceTooltip(domain.source)"
            >
              {{ domain.source.replace('+cache', ' (cached)') }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.latencyLabel }}</dt>
            <dd class="font-mono text-xs tabular-nums text-[var(--ink-primary)] mt-1">
              {{ domain.latencyMs > 0 ? `${domain.latencyMs} ms` : '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.results.scoreLabel }}</dt>
            <dd
              class="font-mono text-xs tabular-nums text-[var(--accent-solar)] font-semibold mt-1"
            >
              {{ domain.score }} / 100
            </dd>
          </div>
        </dl>

        <p v-if="deepLoading" class="text-xs text-[var(--ink-muted)]">
          {{ t.inspector.loadingDeep }}
        </p>
      </section>

      <!-- Brandability Score Bar & Reasons -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-3"
      >
        <div class="flex items-center justify-between">
          <p class="font-mono text-xs uppercase tracking-[0.1em] text-[var(--ink-muted)]">
            {{ t.inspector.brandScoreSection }}
          </p>
          <span class="font-mono text-xs font-bold text-[var(--ink-primary)] tabular-nums">
            {{ domain.score }}%
          </span>
        </div>
        <div class="h-2 rounded-full bg-[var(--bg-muted)] overflow-hidden">
          <div
            class="h-full rounded-full transition-all duration-300"
            :style="{
              width: `${domain.score}%`,
              background: 'linear-gradient(90deg, #FFD23F 0%, #EF6F26 65%, #A32D0C 100%)',
            }"
          />
        </div>
        <div class="flex flex-wrap gap-1.5">
          <span
            v-for="r in domain.reasons"
            :key="r"
            class="px-2.5 py-1 rounded-full bg-[var(--bg-muted)] text-xs text-[var(--ink-secondary)]"
          >
            {{ t.reasons[r] }}
          </span>
        </div>
      </section>

      <!-- Registry Record (when taken / RDAP metadata available) -->
      <section
        v-if="domain.registrar || domain.createdAt || domain.expiresAt"
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <p class="font-mono text-xs uppercase tracking-[0.1em] text-[var(--ink-muted)]">
          {{ t.inspector.registrationSection }}
        </p>
        <dl class="space-y-2 text-sm">
          <div v-if="domain.registrar" class="flex justify-between gap-3">
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.registrarLabel }}</dt>
            <dd class="font-medium text-[var(--ink-primary)] text-right text-xs">
              {{ domain.registrar }}
            </dd>
          </div>
          <div v-if="domain.createdAt" class="flex justify-between gap-3">
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.createdLabel }}</dt>
            <dd class="font-mono text-xs tabular-nums text-[var(--ink-primary)]">
              {{ formatDate(domain.createdAt) }}
            </dd>
          </div>
          <div v-if="domainAgeYears !== null" class="flex justify-between gap-3">
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.ageLabel }}</dt>
            <dd class="font-mono text-xs tabular-nums text-[var(--ink-primary)]">
              {{ fmt(t.inspector.ageYears, { n: domainAgeYears }) }}
            </dd>
          </div>
          <div v-if="domain.expiresAt" class="flex justify-between gap-3">
            <dt class="text-xs text-[var(--ink-muted)]">{{ t.inspector.expiresLabel }}</dt>
            <dd class="font-mono text-xs tabular-nums text-[var(--ink-primary)]">
              {{ formatDate(domain.expiresAt) }}
            </dd>
          </div>
        </dl>
      </section>

      <!-- Full Live DNS Records (NS, A, MX, TXT) -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-3"
      >
        <p class="font-mono text-xs uppercase tracking-[0.1em] text-[var(--ink-muted)]">
          {{ t.inspector.dnsSection }}
        </p>

        <template v-if="hasAnyDns">
          <div v-if="domain.nameservers?.length" class="space-y-1.5">
            <p class="text-xs font-medium text-[var(--ink-muted)]">
              {{ t.inspector.nameserversLabel }}
            </p>
            <ul class="space-y-1">
              <li
                v-for="ns in domain.nameservers"
                :key="ns"
                class="font-mono text-xs text-[var(--ink-primary)] px-2.5 py-1.5 rounded-lg bg-[var(--bg-muted)] truncate"
              >
                {{ ns }}
              </li>
            </ul>
          </div>

          <div v-if="domain.dnsRecords?.length" class="space-y-1.5">
            <p class="text-xs font-medium text-[var(--ink-muted)]">
              {{ t.inspector.aRecordsLabel }}
            </p>
            <div class="flex flex-wrap gap-1.5">
              <span
                v-for="ip in domain.dnsRecords"
                :key="ip"
                class="font-mono text-xs text-[var(--ink-primary)] px-2.5 py-1 rounded-lg bg-[var(--bg-muted)]"
              >
                {{ ip }}
              </span>
            </div>
          </div>

          <div v-if="domain.mxRecords?.length" class="space-y-1.5">
            <p class="text-xs font-medium text-[var(--ink-muted)]">
              {{ t.inspector.mxRecordsLabel }}
            </p>
            <ul class="space-y-1">
              <li
                v-for="mx in domain.mxRecords.slice(0, 4)"
                :key="mx"
                class="font-mono text-xs text-[var(--ink-primary)] px-2.5 py-1.5 rounded-lg bg-[var(--bg-muted)] truncate"
              >
                {{ mx }}
              </li>
            </ul>
          </div>

          <div v-if="domain.txtRecords?.length" class="space-y-1.5">
            <p class="text-xs font-medium text-[var(--ink-muted)]">
              {{ t.inspector.txtRecordsLabel }}
            </p>
            <ul class="space-y-1">
              <li
                v-for="(txt, i) in domain.txtRecords"
                :key="i"
                class="font-mono text-[11px] text-[var(--ink-secondary)] px-2.5 py-1.5 rounded-lg bg-[var(--bg-muted)] break-all"
              >
                {{ txt }}
              </li>
            </ul>
          </div>
        </template>

        <p v-else class="text-xs text-[var(--ink-muted)]">
          {{ deepLoading ? t.inspector.loadingDeep : t.inspector.noRecords }}
        </p>
      </section>

      <!-- Matching Social & Developer Handles -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div>
          <p class="font-mono text-xs uppercase tracking-[0.1em] text-[var(--ink-muted)]">
            {{ t.inspector.handlesSection }}
          </p>
          <p class="text-xs text-[var(--ink-secondary)] mt-0.5">
            {{ fmt(t.inspector.handlesSubtitle, { stem: domain.stem }) }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <a
            v-for="item in handleChecks"
            :key="item.platform"
            :href="item.url"
            target="_blank"
            rel="noopener noreferrer"
            class="h-8 px-3 rounded-full border text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            :class="
              item.status === 'available'
                ? 'border-[var(--status-avail-border)] bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)] hover:opacity-90'
                : item.status === 'taken'
                  ? 'border-[var(--status-taken-border)] bg-[var(--status-taken-bg)] text-[var(--status-taken-ink)] hover:opacity-90'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]/70 text-[var(--ink-secondary)] hover:border-[var(--accent-solar)]/50 hover:text-[var(--ink-primary)]'
            "
          >
            <span
              v-if="item.status === 'available'"
              class="w-1.5 h-1.5 rounded-full bg-[var(--status-avail-ink)] shrink-0"
            />
            <span
              v-else-if="item.status === 'taken'"
              class="w-1.5 h-1.5 rounded-full bg-[var(--status-taken-ink)] shrink-0"
            />
            <span
              v-else-if="item.status === 'checking'"
              class="w-1.5 h-1.5 rounded-full bg-[var(--ink-muted)] animate-pulse shrink-0"
            />
            <span>{{ item.platform }}</span>
            <ExternalLink class="w-3 h-3 opacity-70" />
          </a>
        </div>
      </section>
    </div>

    <template #footer>
      <div v-if="domain" class="space-y-2">
        <div class="flex items-center gap-2">
          <a
            :href="cloudflareUrl(domain.domain)"
            target="_blank"
            rel="noopener noreferrer"
            class="flex-1 h-11 px-4 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-92 transition-opacity"
          >
            <span>{{ t.inspector.checkCloudflare }}</span>
            <ExternalLink class="w-4 h-4" />
          </a>
          <button
            type="button"
            class="h-11 px-3.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-sm font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1.5 cursor-pointer"
            @click="emit('toggleSave', domain)"
          >
            <Heart
              class="w-4 h-4 transition-colors"
              :class="props.saved ? 'fill-[#EF4444] text-[#EF4444]' : 'text-[var(--ink-secondary)]'"
            />
          </button>
        </div>

        <div class="grid grid-cols-3 gap-2">
          <a
            :href="porkbunUrl(domain.domain)"
            target="_blank"
            rel="noopener noreferrer"
            class="h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center justify-center gap-1 transition-colors"
          >
            <span>{{ t.inspector.checkPorkbun }}</span>
            <ExternalLink class="w-3 h-3" />
          </a>
          <a
            :href="icannUrl(domain.domain)"
            target="_blank"
            rel="noopener noreferrer"
            class="h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 hover:bg-[var(--bg-hover)] text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center justify-center gap-1 transition-colors"
          >
            <span>{{ t.inspector.checkIcann }}</span>
            <ExternalLink class="w-3 h-3" />
          </a>
          <button
            type="button"
            class="h-9 px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
            @click="emit('exploreSimilar', domain.stem)"
          >
            <Sparkles class="w-3 h-3 text-[var(--accent-solar)]" />
            <span class="truncate">{{ t.filters.vibe }}</span>
          </button>
        </div>
      </div>
    </template>
  </LiquidGlassSheet>
</template>

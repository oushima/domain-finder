<script setup lang="ts">
import { ExternalLink, Heart, Sparkles } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import type { DomainResult } from '../engine/scanner'
import { formatPrice } from '../lib/currency'
import { t } from '../i18n'

const props = defineProps<{
  domain: DomainResult | null
  saved: boolean
}>()

const emit = defineEmits<{
  close: []
  toggleSave: [item: DomainResult]
  exploreSimilar: [stem: string]
}>()

function formatDate(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso.slice(0, 10) : d.toISOString().slice(0, 10)
}

function cloudflareUrl(domain: string): string {
  return `https://domains.cloudflare.com/?domain=${encodeURIComponent(domain)}`
}
</script>

<template>
  <LiquidGlassSheet
    :open="Boolean(domain)"
    mode="drawer"
    eyebrow="INSPECTOR"
    :title="domain ? domain.domain : t.inspector.title"
    :subtitle="
      domain
        ? `${formatPrice(domain.wholesaleUsd)}${t.results.perYear} · ${t.results.atCostNote}`
        : ''
    "
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div v-if="domain" class="space-y-5">
      <!-- Live Verification Summary -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-3"
      >
        <p class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {{ t.inspector.verificationSection }}
        </p>
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div>
            <dt class="text-[11px] text-[var(--ink-muted)]">{{ t.inspector.statusLabel }}</dt>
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
            <dt class="text-[11px] text-[var(--ink-muted)]">{{ t.inspector.sourceLabel }}</dt>
            <dd class="font-mono text-xs uppercase text-[var(--ink-primary)] mt-1">
              {{ domain.source.replace('+cache', ' (cached)') }}
            </dd>
          </div>
          <div>
            <dt class="text-[11px] text-[var(--ink-muted)]">{{ t.inspector.latencyLabel }}</dt>
            <dd class="font-mono text-xs tabular-nums text-[var(--ink-primary)] mt-1">
              {{ domain.latencyMs > 0 ? `${domain.latencyMs} ms` : '—' }}
            </dd>
          </div>
          <div>
            <dt class="text-[11px] text-[var(--ink-muted)]">{{ t.results.scoreLabel }}</dt>
            <dd
              class="font-mono text-xs tabular-nums text-[var(--accent-solar)] font-semibold mt-1"
            >
              {{ domain.score }} / 100
            </dd>
          </div>
        </dl>
      </section>

      <!-- Brandability Score Bar & Reasons -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-3"
      >
        <div class="flex items-center justify-between">
          <p class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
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
        <p class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {{ t.inspector.registrationSection }}
        </p>
        <dl class="space-y-2 text-xs">
          <div v-if="domain.registrar" class="flex justify-between gap-3">
            <dt class="text-[var(--ink-muted)]">{{ t.inspector.registrarLabel }}</dt>
            <dd class="font-medium text-[var(--ink-primary)] text-right">{{ domain.registrar }}</dd>
          </div>
          <div v-if="domain.createdAt" class="flex justify-between gap-3">
            <dt class="text-[var(--ink-muted)]">{{ t.inspector.createdLabel }}</dt>
            <dd class="font-mono tabular-nums text-[var(--ink-primary)]">
              {{ formatDate(domain.createdAt) }}
            </dd>
          </div>
          <div v-if="domain.expiresAt" class="flex justify-between gap-3">
            <dt class="text-[var(--ink-muted)]">{{ t.inspector.expiresLabel }}</dt>
            <dd class="font-mono tabular-nums text-[var(--ink-primary)]">
              {{ formatDate(domain.expiresAt) }}
            </dd>
          </div>
        </dl>
      </section>

      <!-- DNS & Nameservers -->
      <section
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <p class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {{ t.inspector.dnsSection }}
        </p>
        <ul v-if="domain.nameservers && domain.nameservers.length > 0" class="space-y-1.5">
          <li
            v-for="ns in domain.nameservers"
            :key="ns"
            class="font-mono text-xs text-[var(--ink-primary)] px-2.5 py-1.5 rounded-lg bg-[var(--bg-muted)] truncate"
          >
            {{ ns }}
          </li>
        </ul>
        <p v-else class="text-xs text-[var(--ink-muted)]">
          {{ t.inspector.noRecords }}
        </p>
      </section>
    </div>

    <template #footer>
      <div v-if="domain" class="flex flex-col gap-2">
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
              class="w-4 h-4"
              :class="
                props.saved
                  ? 'fill-[var(--accent-solar)] text-[var(--accent-solar)]'
                  : 'text-[var(--ink-secondary)]'
              "
            />
          </button>
        </div>
        <button
          type="button"
          class="w-full h-10 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          @click="emit('exploreSimilar', domain.stem)"
        >
          <Sparkles class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
          {{ t.inspector.exploreSimilar }}
        </button>
      </div>
    </template>
  </LiquidGlassSheet>
</template>

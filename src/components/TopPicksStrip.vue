<script setup lang="ts">
import { ref } from 'vue'
import { ChevronLeft, ChevronRight, Heart, Sparkles } from '@lucide/vue'
import type { DomainResult } from '../engine/scanner'
import { formatPrice } from '../lib/currency'
import { t } from '../i18n'
import { MOTION, pressSpring, springTo } from '../lib/motion'

defineProps<{
  picks: DomainResult[]
  savedDomains: Set<string>
}>()

const emit = defineEmits<{
  toggleSave: [result: DomainResult]
  inspect: [result: DomainResult]
}>()

const trackRef = ref<HTMLDivElement | null>(null)

function scrollTrack(dir: -1 | 1): void {
  if (!trackRef.value) return
  trackRef.value.scrollBy({ left: dir * 310, behavior: 'smooth' })
}

function onHeartClick(event: MouseEvent, item: DomainResult): void {
  const icon = (event.currentTarget as HTMLElement)?.querySelector('svg')
  if (icon) springTo(icon, { scale: [1, 1.28, 1] }, MOTION.heart)
  emit('toggleSave', item)
}
</script>

<template>
  <section v-if="picks.length > 0" class="space-y-3">
    <div class="flex items-end justify-between gap-2">
      <div>
        <p class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--accent-solar)]">
          {{ t.results.topPicksEyebrow }}
        </p>
        <h3
          class="text-base font-bold tracking-tight text-[var(--ink-primary)] flex items-center gap-1.5"
        >
          <Sparkles class="w-4 h-4 text-[var(--accent-solar)]" />
          <span>{{ t.results.topPicksTitle }}</span>
          <span
            class="ml-1 px-2 py-0.5 rounded-full bg-[var(--bg-muted)] font-mono text-[11px] font-semibold text-[var(--ink-secondary)] tabular-nums"
          >
            {{ picks.length }}
          </span>
        </h3>
      </div>

      <div v-if="picks.length > 3" class="hidden md:flex items-center gap-1.5">
        <button
          type="button"
          class="w-8 h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          aria-label="Scroll left"
          @click="scrollTrack(-1)"
        >
          <ChevronLeft class="w-4 h-4" />
        </button>
        <button
          type="button"
          class="w-8 h-8 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          aria-label="Scroll right"
          @click="scrollTrack(1)"
        >
          <ChevronRight class="w-4 h-4" />
        </button>
      </div>
    </div>

    <div
      ref="trackRef"
      class="flex gap-3 overflow-x-auto snap-x snap-mandatory no-scrollbar pb-1 -mx-4 px-4 scroll-px-4 sm:-mx-6 sm:px-6 sm:scroll-px-6 md:mx-0 md:px-0 md:scroll-px-0"
    >
      <article
        v-for="(item, idx) in picks"
        :key="item.domain"
        class="snap-start snap-always shrink-0 w-[78vw] max-w-[300px] md:w-[292px] relative p-4 rounded-[18px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/50 transition-colors flex flex-col justify-between gap-3 overflow-hidden"
        @pointerdown="
          $event.pointerType === 'mouse' && pressSpring($event.currentTarget as HTMLElement, true)
        "
        @pointerup="pressSpring($event.currentTarget as HTMLElement, false)"
        @pointerleave="pressSpring($event.currentTarget as HTMLElement, false)"
      >
        <div
          aria-hidden="true"
          class="pointer-events-none absolute -top-8 -right-8 w-28 h-28 halftone-corner opacity-30"
        />

        <div class="relative space-y-2">
          <div class="flex items-center justify-between gap-2">
            <span
              class="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--ink-muted)]"
            >
              <span class="font-semibold text-[var(--accent-solar)]"
                >#{{ String(idx + 1).padStart(2, '0') }}</span
              >
              <span>·</span>
              <span class="tabular-nums">{{ item.score }}/100</span>
            </span>

            <button
              type="button"
              class="w-9 h-9 -mr-2 -mt-2 rounded-full flex items-center justify-center hover:bg-[var(--bg-hover)] transition-colors cursor-pointer"
              :aria-label="t.results.save"
              @click.stop="onHeartClick($event, item)"
            >
              <Heart
                class="w-4 h-4 transition-colors"
                :class="
                  savedDomains.has(item.domain)
                    ? 'fill-[#EF4444] text-[#EF4444]'
                    : 'text-[var(--ink-muted)]'
                "
              />
            </button>
          </div>

          <button
            type="button"
            class="block w-full text-left cursor-pointer"
            @click="emit('inspect', item)"
          >
            <p class="text-lg font-extrabold tracking-tight text-[var(--ink-primary)] truncate">
              {{ item.stem
              }}<span class="font-mono text-[var(--accent-solar)]">.{{ item.tld }}</span>
            </p>
            <p class="text-xs text-[var(--ink-secondary)] mt-1 flex items-center gap-1.5">
              <span
                v-if="item.language"
                class="px-1.5 py-[1px] rounded bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono text-[10px] uppercase text-[var(--ink-secondary)] shrink-0"
              >
                {{ item.language }}
              </span>
              <span class="truncate">{{ item.reasons.map((r) => t.reasons[r]).join(' · ') }}</span>
            </p>
          </button>
        </div>

        <div
          class="relative pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2"
        >
          <span class="font-mono text-xs font-semibold text-[var(--ink-primary)] tabular-nums">
            {{ formatPrice(item.wholesaleUsd)
            }}<span class="text-[var(--ink-muted)] font-normal">{{ t.results.perYear }}</span>
          </span>
          <span
            class="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--status-avail-ink)]"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-[var(--status-avail-ink)]" />
            {{ t.results.statusAvailable }}
          </span>
        </div>
      </article>
      <!-- Preserves trailing right padding in Safari flex scroll containers -->
      <div aria-hidden="true" class="md:hidden shrink-0 w-1" />
    </div>
  </section>
</template>

<script setup lang="ts">
import { Globe, Heart, Search, SlidersHorizontal } from '@lucide/vue'
import { t } from '../i18n'
import { pressSpring } from '../lib/motion'

defineProps<{
  tldCount: number
  patternCount: number
  shortlistCount: number
  hidden?: boolean
}>()

const emit = defineEmits<{
  search: []
  extensions: []
  pattern: []
  shortlist: []
}>()
</script>

<template>
  <nav
    v-if="!hidden"
    :aria-label="t.mobileNav.label"
    class="md:hidden fixed z-30 left-3 right-3 bottom-[max(10px,env(safe-area-inset-bottom,0px))] max-w-[420px] mx-auto liquid-glass rounded-full p-1.5 grid grid-cols-4 gap-1"
  >
    <button
      type="button"
      class="h-12 rounded-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]/75 transition-colors cursor-pointer"
      @click="emit('search')"
      @pointerdown="pressSpring($event.currentTarget as HTMLElement, true)"
      @pointerup="pressSpring($event.currentTarget as HTMLElement, false)"
      @pointerleave="pressSpring($event.currentTarget as HTMLElement, false)"
    >
      <Search class="w-[18px] h-[18px] text-[var(--accent-solar)]" />
      <span class="truncate max-w-full px-1">{{ t.mobileNav.search }}</span>
    </button>

    <button
      type="button"
      class="relative h-12 rounded-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]/75 transition-colors cursor-pointer"
      @click="emit('extensions')"
      @pointerdown="pressSpring($event.currentTarget as HTMLElement, true)"
      @pointerup="pressSpring($event.currentTarget as HTMLElement, false)"
      @pointerleave="pressSpring($event.currentTarget as HTMLElement, false)"
    >
      <Globe class="w-[18px] h-[18px]" />
      <span class="truncate max-w-full px-1">{{ t.mobileNav.extensions }}</span>
      <span
        class="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[var(--bg-muted)] border border-[var(--border-subtle)] font-mono text-[10px] font-bold text-[var(--ink-primary)] inline-flex items-center justify-center tabular-nums"
      >
        {{ tldCount }}
      </span>
    </button>

    <button
      type="button"
      class="relative h-12 rounded-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer hover:bg-[var(--bg-hover)]/75"
      :class="
        patternCount > 0
          ? 'text-[var(--accent-solar)] bg-[var(--accent-solar)]/10'
          : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
      "
      @click="emit('pattern')"
      @pointerdown="pressSpring($event.currentTarget as HTMLElement, true)"
      @pointerup="pressSpring($event.currentTarget as HTMLElement, false)"
      @pointerleave="pressSpring($event.currentTarget as HTMLElement, false)"
    >
      <SlidersHorizontal class="w-[18px] h-[18px]" />
      <span class="truncate max-w-full px-1">{{ t.mobileNav.rules }}</span>
      <span
        v-if="patternCount > 0"
        class="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[var(--accent-solar)] text-[var(--ink-on-accent)] font-mono text-[10px] font-bold inline-flex items-center justify-center tabular-nums"
      >
        {{ patternCount }}
      </span>
    </button>

    <button
      type="button"
      class="relative h-12 rounded-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer hover:bg-[var(--bg-hover)]/75"
      :class="
        shortlistCount > 0
          ? 'text-[var(--ink-primary)]'
          : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
      "
      @click="emit('shortlist')"
      @pointerdown="pressSpring($event.currentTarget as HTMLElement, true)"
      @pointerup="pressSpring($event.currentTarget as HTMLElement, false)"
      @pointerleave="pressSpring($event.currentTarget as HTMLElement, false)"
    >
      <Heart
        class="w-[18px] h-[18px] transition-colors"
        :class="shortlistCount > 0 ? 'fill-[#EF4444] text-[#EF4444]' : ''"
      />
      <span class="truncate max-w-full px-1">{{ t.mobileNav.saved }}</span>
      <span
        v-if="shortlistCount > 0"
        class="absolute top-1.5 right-3 min-w-[16px] h-4 px-1 rounded-full bg-[#EF4444] text-white font-mono text-[10px] font-bold inline-flex items-center justify-center tabular-nums"
      >
        {{ shortlistCount }}
      </span>
    </button>
  </nav>
</template>

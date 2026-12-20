<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, ExternalLink, ShieldCheck } from '@lucide/vue'
import BrandMark from './BrandMark.vue'
import { t } from '../i18n'

const props = defineProps<{
  page: 'privacy' | 'terms'
}>()

const emit = defineEmits<{
  back: []
  switchPage: [page: 'privacy' | 'terms']
}>()

const scrolled = ref(false)

function onScroll(): void {
  scrolled.value = window.scrollY > 10
}

watch(
  () => props.page,
  () => {
    window.scrollTo(0, 0)
  },
)

onMounted(() => {
  window.scrollTo(0, 0)
  window.addEventListener('scroll', onScroll, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
})
</script>

<template>
  <div class="app-shell min-h-dvh flex flex-col relative overflow-x-clip">
    <!-- Sticky Safe-Area Header (zero top border seam) -->
    <header
      class="sticky top-0 z-30 transition-all duration-200 pt-[var(--safe-top)]"
      :class="scrolled ? 'liquid-glass-header' : 'bg-transparent border-b border-transparent'"
    >
      <div
        class="max-w-[780px] mx-auto h-13 sm:h-15 pl-[max(14px,var(--safe-left))] pr-[max(14px,var(--safe-right))] sm:px-6 flex items-center justify-between gap-3"
      >
        <button
          type="button"
          class="h-10 px-3.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-sm font-semibold text-[var(--ink-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0"
          @click="emit('back')"
        >
          <ArrowLeft class="w-4 h-4 text-[var(--accent-solar)] shrink-0" />
          <span>{{ t.legal.back }}</span>
        </button>

        <button
          type="button"
          class="flex items-center gap-2 shrink-0 cursor-pointer"
          @click="emit('back')"
        >
          <BrandMark class="w-7 h-7" />
          <span class="text-base font-extrabold tracking-tight text-[var(--ink-primary)]">
            {{ t.app.name }}
          </span>
        </button>
      </div>
    </header>

    <main class="flex-1 w-full max-w-[780px] mx-auto px-4 sm:px-6 pt-6 pb-16 sm:pt-10 space-y-6">
      <div class="space-y-2.5">
        <p
          class="font-mono text-xs uppercase tracking-[0.14em] text-[var(--accent-solar)] inline-flex items-center gap-1.5"
        >
          <ShieldCheck class="w-3.5 h-3.5" />
          <span>{{
            props.page === 'privacy' ? t.legal.privacyEyebrow : t.legal.termsEyebrow
          }}</span>
        </p>
        <h1 class="text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--ink-primary)]">
          {{ props.page === 'privacy' ? t.legal.privacyTitle : t.legal.termsTitle }}
        </h1>
        <p class="text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed">
          {{ props.page === 'privacy' ? t.legal.privacyIntro : t.legal.termsIntro }}
        </p>
        <p class="text-xs font-mono text-[var(--ink-muted)] pt-1">
          {{ t.legal.lastUpdated }}
        </p>
      </div>

      <div class="space-y-3.5">
        <section
          v-for="sec in props.page === 'privacy' ? t.legal.privacySections : t.legal.termsSections"
          :key="sec.title"
          class="p-5 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2"
        >
          <h2 class="text-base font-bold text-[var(--ink-primary)]">
            {{ sec.title }}
          </h2>
          <p class="text-sm text-[var(--ink-secondary)] leading-relaxed">
            {{ sec.body }}
          </p>
        </section>
      </div>

      <div
        class="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-muted)]"
      >
        <div class="flex items-center gap-4">
          <button
            type="button"
            class="font-medium transition-colors cursor-pointer"
            :class="
              props.page === 'privacy'
                ? 'text-[var(--accent-solar)] font-semibold'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            "
            @click="emit('switchPage', 'privacy')"
          >
            {{ t.legal.privacyTitle }}
          </button>
          <button
            type="button"
            class="font-medium transition-colors cursor-pointer"
            :class="
              props.page === 'terms'
                ? 'text-[var(--accent-solar)] font-semibold'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            "
            @click="emit('switchPage', 'terms')"
          >
            {{ t.legal.termsTitle }}
          </button>
        </div>

        <a
          href="https://github.com/oushima/solaris-domain-name-search"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex items-center gap-1 text-[var(--ink-secondary)] hover:text-[var(--accent-solar)] transition-colors"
        >
          <span>GitHub · GNU AGPL-3.0</span>
          <ExternalLink class="w-3 h-3" />
        </a>
      </div>
    </main>
  </div>
</template>

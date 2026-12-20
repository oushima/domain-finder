<script setup lang="ts">
import { computed } from 'vue'
import { Download, Monitor, Smartphone } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { t } from '../i18n'

const props = defineProps<{
  open: boolean
  canPrompt: boolean
}>()

const emit = defineEmits<{
  close: []
  install: []
}>()

const isStandalone = computed(() => {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  )
})

const detectedBrowser = computed<'edge' | 'chrome' | 'ios' | 'mac-safari' | 'other'>(() => {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent
  if (/Edg\//i.test(ua)) return 'edge'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) return 'chrome'
  if (/Safari\//i.test(ua) && /Macintosh/i.test(ua)) return 'mac-safari'
  return 'other'
})

const orderedGuides = computed(() => {
  const all = [
    {
      id: 'edge' as const,
      icon: Monitor,
      title: t.value.installGuide.edgeTitle,
      steps: t.value.installGuide.edgeSteps,
      tip: t.value.installGuide.edgeRefreshTip,
    },
    {
      id: 'chrome' as const,
      icon: Monitor,
      title: t.value.installGuide.chromeTitle,
      steps: t.value.installGuide.chromeSteps,
      tip: '',
    },
    {
      id: 'ios' as const,
      icon: Smartphone,
      title: t.value.installGuide.iosTitle,
      steps: t.value.installGuide.iosSteps,
      tip: '',
    },
    {
      id: 'mac-safari' as const,
      icon: Monitor,
      title: t.value.installGuide.macSafariTitle,
      steps: t.value.installGuide.macSafariSteps,
      tip: '',
    },
  ]
  const detected = detectedBrowser.value
  return all.slice().sort((a, b) => (a.id === detected ? -1 : b.id === detected ? 1 : 0))
})
</script>

<template>
  <LiquidGlassSheet
    :open="open"
    :eyebrow="t.installGuide.eyebrow"
    :title="t.installGuide.title"
    :subtitle="t.installGuide.subtitle"
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div class="space-y-4">
      <div
        v-if="props.canPrompt"
        class="p-4 rounded-2xl bg-[var(--accent-solar)]/10 border border-[var(--accent-solar)]/45 flex flex-wrap items-center justify-between gap-3"
      >
        <p class="text-sm font-semibold text-[var(--ink-primary)]">
          {{ t.installGuide.instantButton }}
        </p>
        <button
          type="button"
          class="h-10 px-4 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-92 transition-opacity cursor-pointer shrink-0"
          @click="emit('install')"
        >
          <Download class="w-4 h-4" />
          <span>{{ t.extras.installApp }}</span>
        </button>
      </div>

      <p
        v-else-if="isStandalone"
        class="px-3.5 py-2.5 rounded-xl bg-[var(--status-avail-bg)] border border-[var(--status-avail-border)] text-xs font-medium text-[var(--status-avail-ink)]"
      >
        {{ t.installGuide.installedNotice }}
      </p>

      <div class="space-y-3">
        <section
          v-for="guide in orderedGuides"
          :key="guide.id"
          class="p-4 rounded-2xl border space-y-2"
          :class="
            guide.id === detectedBrowser
              ? 'bg-[var(--bg-elevated)] border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/75 border-[var(--border-subtle)]'
          "
        >
          <p class="text-sm font-bold text-[var(--ink-primary)] flex items-center gap-2">
            <component
              :is="guide.icon"
              class="w-4 h-4 shrink-0"
              :class="
                guide.id === detectedBrowser
                  ? 'text-[var(--accent-solar)]'
                  : 'text-[var(--ink-muted)]'
              "
            />
            <span>{{ guide.title }}</span>
          </p>
          <ol
            class="space-y-1.5 text-xs text-[var(--ink-secondary)] leading-relaxed list-decimal pl-4"
          >
            <li v-for="(step, idx) in guide.steps" :key="idx">
              {{ step }}
            </li>
          </ol>
          <p
            v-if="guide.tip"
            class="text-xs text-[var(--ink-muted)] pt-1 border-t border-[var(--border-subtle)] leading-relaxed"
          >
            {{ guide.tip }}
          </p>
        </section>
      </div>
    </div>
  </LiquidGlassSheet>
</template>

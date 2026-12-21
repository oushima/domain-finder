<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Copy, Download, Globe, Monitor, Smartphone } from '@lucide/vue'
import BrandMark from './BrandMark.vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import MotionStateButton from './MotionStateButton.vue'
import { t } from '../i18n'

const props = defineProps<{
  open: boolean
  canPrompt: boolean
}>()

const emit = defineEmits<{
  close: []
  install: []
}>()

const copiedUrl = ref<string | null>(null)

async function copyAppUrl(url: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(url)
    copiedUrl.value = url
    window.setTimeout(() => {
      if (copiedUrl.value === url) copiedUrl.value = null
    }, 1800)
  } catch {
    /* Clipboard unavailable. */
  }
}

const isStandalone = computed(() => {
  if (typeof window === 'undefined') return false
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches
  )
})

type BrowserId =
  | 'edge'
  | 'chrome'
  | 'brave'
  | 'opera-vivaldi'
  | 'firefox'
  | 'android'
  | 'ios'
  | 'mac-safari'
  | 'other'

const detectedBrowser = computed<BrowserId>(() => {
  if (typeof navigator === 'undefined') return 'other'
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  if (/Edg\//i.test(ua)) return 'edge'
  if ('brave' in navigator) return 'brave'
  if (/Vivaldi|OPR\//i.test(ua)) return 'opera-vivaldi'
  if (/Firefox\//i.test(ua)) return 'firefox'
  if (/Chrome\//i.test(ua)) return 'chrome'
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
      manageUrls: ['edge://apps'],
    },
    {
      id: 'chrome' as const,
      icon: Monitor,
      title: t.value.installGuide.chromeTitle,
      steps: t.value.installGuide.chromeSteps,
      tip: '',
      manageUrls: ['chrome://apps'],
    },
    {
      id: 'brave' as const,
      icon: Monitor,
      title: t.value.installGuide.braveTitle,
      steps: t.value.installGuide.braveSteps,
      tip: '',
      manageUrls: ['brave://apps'],
    },
    {
      id: 'opera-vivaldi' as const,
      icon: Monitor,
      title: t.value.installGuide.operaVivaldiTitle,
      steps: t.value.installGuide.operaVivaldiSteps,
      tip: '',
      manageUrls: ['vivaldi://apps', 'opera://apps'],
    },
    {
      id: 'mac-safari' as const,
      icon: Monitor,
      title: t.value.installGuide.macSafariTitle,
      steps: t.value.installGuide.macSafariSteps,
      tip: '',
      manageUrls: [] as string[],
    },
    {
      id: 'ios' as const,
      icon: Smartphone,
      title: t.value.installGuide.iosTitle,
      steps: t.value.installGuide.iosSteps,
      tip: '',
      manageUrls: [] as string[],
    },
    {
      id: 'android' as const,
      icon: Smartphone,
      title: t.value.installGuide.androidTitle,
      steps: t.value.installGuide.androidSteps,
      tip: '',
      manageUrls: [] as string[],
    },
    {
      id: 'firefox' as const,
      icon: Globe,
      title: t.value.installGuide.firefoxTitle,
      steps: t.value.installGuide.firefoxSteps,
      tip: '',
      manageUrls: [] as string[],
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
        class="p-4 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-subtle)] space-y-2.5"
      >
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span
            class="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-primary)]"
          >
            <BrandMark class="w-4 h-4" />
            <span>{{ t.app.name }}</span>
          </span>
          <button
            type="button"
            class="h-9 px-3.5 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-92 transition-opacity cursor-pointer shrink-0"
            @click="emit('install')"
          >
            <Download class="w-3.5 h-3.5" />
            <span>{{ t.extras.installApp }}</span>
          </button>
        </div>
        <p class="text-sm font-medium text-[var(--ink-primary)]">
          {{ t.installGuide.instantButton }}
        </p>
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
          class="p-4 rounded-2xl border space-y-2.5"
          :class="
            guide.id === detectedBrowser
              ? 'bg-[var(--bg-elevated)] border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/75 border-[var(--border-subtle)]'
          "
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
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

            <div v-if="guide.manageUrls.length > 0" class="flex flex-wrap items-center gap-1.5">
              <MotionStateButton
                v-for="url in guide.manageUrls"
                :key="url"
                :active="copiedUrl === url"
                button-class="h-8 px-2.5 rounded-lg border text-xs font-mono font-semibold inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                :class="
                  copiedUrl === url
                    ? 'border-[var(--status-avail-border)] bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-muted)] hover:border-[var(--accent-solar)] text-[var(--ink-primary)]'
                "
                @click="copyAppUrl(url)"
              >
                <template #idle>
                  <span>{{ url }}</span>
                  <Copy class="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
                </template>
                <template #active>
                  <span>{{ url }}</span>
                  <Check class="w-3.5 h-3.5 shrink-0" />
                </template>
              </MotionStateButton>
            </div>
          </div>

          <ol
            class="space-y-1.5 text-xs text-[var(--ink-secondary)] leading-relaxed list-decimal pl-4"
          >
            <li v-for="(step, idx) in guide.steps" :key="idx">
              {{ step }}
            </li>
          </ol>

          <p
            v-if="guide.tip"
            class="text-xs text-[var(--ink-muted)] pt-2 border-t border-[var(--border-subtle)] leading-relaxed"
          >
            {{ guide.tip }}
          </p>
        </section>
      </div>
    </div>
  </LiquidGlassSheet>
</template>

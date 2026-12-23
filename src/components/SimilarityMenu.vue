<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  AudioLines,
  BookMarked,
  Check,
  ChevronDown,
  Eye,
  Globe,
  RotateCcw,
  Sparkles,
} from '@lucide/vue'
import FlagIcon from './FlagIcon.vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { WORLD_LANGUAGES, getLocalizedLanguageName } from '../lib/languages'
import { MOTION, pressSpring, springTo } from '../lib/motion'
import { currentLocale, t } from '../i18n'
import type { SoundFeel } from '../engine/patterns'
import type { SimilarityAxis, SimilarityLangScope } from '../lib/similarity'

const props = withDefaults(
  defineProps<{
    axes: SimilarityAxis[]
    scope: SimilarityLangScope
    soundFeel: SoundFeel
    selectedLanguages: string[]
    hasQuery: boolean
    fullWidthMobile?: boolean
  }>(),
  {
    fullWidthMobile: false,
  },
)

const emit = defineEmits<{
  'update:axes': [value: SimilarityAxis[]]
  'update:scope': [value: SimilarityLangScope]
  'update:soundFeel': [value: SoundFeel]
}>()

const open = ref(false)
const rendered = ref(false)
const isMobile = ref(false)
const rootRef = ref<HTMLDivElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLDivElement | null>(null)
const floatingStyle = ref<Record<string, string>>({})

const axisItems = computed(() => [
  {
    id: 'look' as SimilarityAxis,
    label: t.value.similarity.lookLabel,
    shortLabel: t.value.similarity.lookShort,
    desc: t.value.similarity.lookDesc,
    icon: Eye,
  },
  {
    id: 'sound' as SimilarityAxis,
    label: t.value.similarity.soundLabel,
    shortLabel: t.value.similarity.soundShort,
    desc: t.value.similarity.soundDesc,
    icon: AudioLines,
  },
  {
    id: 'meaning' as SimilarityAxis,
    label: t.value.similarity.meaningLabel,
    shortLabel: t.value.similarity.meaningShort,
    desc: t.value.similarity.meaningDesc,
    icon: BookMarked,
  },
])

const feelItems = computed(() => [
  { id: 'any' as SoundFeel, label: t.value.similarity.feelAny },
  { id: 'grounded' as SoundFeel, label: t.value.similarity.feelGrounded },
  { id: 'crisp' as SoundFeel, label: t.value.similarity.feelCrisp },
  { id: 'flowing' as SoundFeel, label: t.value.similarity.feelFlowing },
])

const isActive = computed(() => props.axes.length > 0 || props.soundFeel !== 'any')

const triggerSummary = computed(() => {
  if (props.axes.length === 0) {
    if (props.soundFeel !== 'any') {
      return (
        feelItems.value.find((f) => f.id === props.soundFeel)?.label ?? t.value.similarity.label
      )
    }
    return t.value.similarity.label
  }
  if (props.axes.length === 3) return t.value.similarity.allThree
  return props.axes
    .map((a) => axisItems.value.find((item) => item.id === a)?.shortLabel ?? a)
    .join(' · ')
})

const selectedLangBadges = computed(() =>
  props.selectedLanguages.slice(0, 3).map((code) => ({
    code,
    flag: WORLD_LANGUAGES.find((l) => l.code === code)?.flag ?? 'US',
    name: getLocalizedLanguageName(code, currentLocale.value),
  })),
)

function toggleAxis(axis: SimilarityAxis): void {
  const exists = props.axes.includes(axis)
  const next = exists ? props.axes.filter((a) => a !== axis) : [...props.axes, axis]
  emit('update:axes', next)
}

function setScope(next: SimilarityLangScope): void {
  if (next === props.scope) return
  emit('update:scope', next)
}

function clearAxes(): void {
  emit('update:axes', [])
  if (props.soundFeel !== 'any') emit('update:soundFeel', 'any')
}

function setSoundFeel(next: SoundFeel): void {
  if (next === props.soundFeel) return
  emit('update:soundFeel', next)
}

function syncViewport(): void {
  if (typeof window === 'undefined') return
  isMobile.value = window.innerWidth < 640
}

function computeFloatingPosition(): void {
  if (typeof window === 'undefined' || !triggerRef.value) {
    floatingStyle.value = {}
    return
  }
  const vw = window.innerWidth
  const rect = triggerRef.value.getBoundingClientRect()
  const margin = 12
  const panelWidth = Math.min(344, vw - margin * 2)
  if (vw < 640) {
    const targetLeft = Math.max(margin, Math.min(rect.left, vw - panelWidth - margin))
    const offsetLeft = targetLeft - rect.left
    floatingStyle.value = {
      left: `${Math.round(offsetLeft)}px`,
      right: 'auto',
      width: `${Math.round(panelWidth)}px`,
    }
    return
  }
  if (rect.left + panelWidth > vw - margin) {
    floatingStyle.value = { right: '0px', left: 'auto' }
  } else {
    floatingStyle.value = { left: '0px', right: 'auto' }
  }
}

async function setOpen(next: boolean): Promise<void> {
  if (next === open.value) return
  syncViewport()
  if (next) {
    open.value = true
    if (isMobile.value) {
      rendered.value = false
      return
    }
    computeFloatingPosition()
    rendered.value = true
    await nextTick()
    if (menuRef.value) {
      menuRef.value.style.opacity = '0'
      menuRef.value.style.transform = 'scale(0.95) translateY(-6px)'
      springTo(menuRef.value, { opacity: 1, scale: 1, y: 0 }, MOTION.popover)
    }
  } else {
    open.value = false
    if (menuRef.value && rendered.value) {
      await springTo(menuRef.value, { opacity: 0, scale: 0.96, y: -4 }, MOTION.snappy)
    }
    rendered.value = false
  }
}

function onOutsideClick(e: MouseEvent): void {
  if (!open.value || isMobile.value) return
  if (rootRef.value && !rootRef.value.contains(e.target as Node)) {
    void setOpen(false)
  }
}

function onKeydown(e: KeyboardEvent): void {
  if (!open.value) return
  if (e.key === 'Escape') {
    e.stopPropagation()
    void setOpen(false)
    triggerRef.value?.focus()
  }
}

function onResize(): void {
  syncViewport()
  if (open.value && !isMobile.value) computeFloatingPosition()
}

onMounted(() => {
  syncViewport()
  document.addEventListener('pointerdown', onOutsideClick)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', onResize, { passive: true })
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutsideClick)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', onResize)
})
</script>

<template>
  <div
    ref="rootRef"
    class="relative"
    :class="fullWidthMobile ? 'flex w-full sm:inline-flex sm:w-auto' : 'inline-flex'"
  >
    <button
      ref="triggerRef"
      type="button"
      class="inline-flex items-center justify-center gap-1.5 sm:gap-2 h-[42px] px-3.5 sm:px-4 rounded-full border text-sm font-medium transition-colors cursor-pointer select-none box-border"
      :class="[
        isActive
          ? 'border-[var(--accent-solar)]/60 bg-[var(--accent-solar)]/12 text-[var(--ink-primary)] font-semibold'
          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
        fullWidthMobile ? 'w-full sm:w-auto justify-between sm:justify-center' : '',
      ]"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="t.similarity.title"
      @click="setOpen(!open)"
      @pointerdown="pressSpring(triggerRef, true)"
      @pointerup="pressSpring(triggerRef, false)"
      @pointerleave="pressSpring(triggerRef, false)"
    >
      <span class="inline-flex items-center gap-1.5 min-w-0">
        <Sparkles
          class="w-4 h-4 shrink-0"
          :class="isActive ? 'text-[var(--accent-solar)]' : 'text-[var(--ink-muted)]'"
        />
        <span class="truncate max-w-[148px]">{{ triggerSummary }}</span>
      </span>
      <ChevronDown
        class="w-3.5 h-3.5 text-[var(--ink-muted)] transition-transform duration-200 shrink-0"
        :class="open ? 'rotate-180 text-[var(--accent-solar)]' : ''"
      />
    </button>

    <div
      v-if="rendered && !isMobile"
      ref="menuRef"
      role="dialog"
      :aria-label="t.similarity.title"
      class="liquid-glass absolute top-[calc(100%+8px)] z-50 rounded-[25px] p-3 w-[min(344px,calc(100vw-24px))] space-y-3"
      :style="floatingStyle"
    >
      <!-- Header -->
      <div class="flex items-start justify-between gap-2 px-1">
        <div>
          <p class="text-sm font-bold text-[var(--ink-primary)]">{{ t.similarity.title }}</p>
          <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
            {{ t.similarity.subtitle }}
          </p>
        </div>
        <button
          v-if="isActive"
          type="button"
          class="shrink-0 h-7 px-2.5 rounded-full text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1 transition-colors cursor-pointer"
          @click="clearAxes"
        >
          <RotateCcw class="w-3 h-3" />
          <span>{{ t.similarity.clear }}</span>
        </button>
      </div>

      <!-- 3 Multi-select Similarity Axes (Look / Sound / Meaning) -->
      <div class="flex flex-col gap-1.5">
        <button
          v-for="item in axisItems"
          :key="item.id"
          type="button"
          role="checkbox"
          :aria-checked="axes.includes(item.id)"
          class="w-full p-2.5 rounded-xl border text-left flex items-start justify-between gap-2.5 transition-colors cursor-pointer"
          :class="
            axes.includes(item.id)
              ? 'border-[var(--accent-solar)]/55 bg-[var(--accent-solar)]/12'
              : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
          "
          @click="toggleAxis(item.id)"
        >
          <span class="flex items-start gap-2.5 min-w-0">
            <span
              class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
              :class="
                axes.includes(item.id)
                  ? 'bg-[var(--accent-solar)]/18 text-[var(--accent-solar)]'
                  : 'bg-[var(--bg-muted)] text-[var(--ink-secondary)]'
              "
            >
              <component :is="item.icon" class="w-4 h-4" />
            </span>
            <span class="min-w-0">
              <span class="block text-[13.5px] font-semibold text-[var(--ink-primary)]">
                {{ item.label }}
              </span>
              <span class="block text-xs text-[var(--ink-muted)] leading-snug mt-0.5">
                {{ item.desc }}
              </span>
            </span>
          </span>
          <span
            class="w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 mt-1 transition-colors"
            :class="
              axes.includes(item.id)
                ? 'bg-[var(--accent-solar)] border-[var(--accent-solar)] text-[var(--ink-on-accent)]'
                : 'border-[var(--border-strong)] bg-transparent'
            "
          >
            <Check v-if="axes.includes(item.id)" class="w-3 h-3 stroke-[3]" />
          </span>
        </button>
      </div>

      <!-- Sound Character (Grounded / Crisp / Flowing) -->
      <div class="pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
        <p class="px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {{ t.similarity.feelLabel }}
        </p>
        <div
          class="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--bg-muted)]/85 border border-[var(--border-subtle)]"
        >
          <button
            v-for="item in feelItems"
            :key="item.id"
            type="button"
            class="h-8 px-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer truncate"
            :class="
              soundFeel === item.id
                ? 'bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs border border-[var(--border-subtle)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            "
            @click="setSoundFeel(item.id)"
          >
            {{ item.label }}
          </button>
        </div>
      </div>

      <!-- Language Scope Selector (All 78 languages vs Selected languages only) -->
      <div class="pt-2.5 border-t border-[var(--border-subtle)] space-y-2">
        <p class="px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {{ t.similarity.scopeLabel }}
        </p>
        <div
          class="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-muted)]/85 border border-[var(--border-subtle)]"
        >
          <button
            type="button"
            class="h-8.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            :class="
              scope === 'all'
                ? 'bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs border border-[var(--border-subtle)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            "
            @click="setScope('all')"
          >
            <Globe class="w-3.5 h-3.5 text-[var(--accent-solar)] shrink-0" />
            <span class="truncate">{{ t.similarity.scopeAll }}</span>
          </button>

          <button
            type="button"
            class="h-8.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            :class="
              scope === 'selected'
                ? 'bg-[var(--bg-elevated)] text-[var(--ink-primary)] shadow-xs border border-[var(--border-subtle)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            "
            @click="setScope('selected')"
          >
            <span
              v-if="selectedLangBadges.length > 0"
              class="inline-flex items-center -space-x-1 shrink-0"
            >
              <FlagIcon v-for="b in selectedLangBadges.slice(0, 2)" :key="b.code" :code="b.flag" />
            </span>
            <span class="truncate">{{ t.similarity.scopeSelected }}</span>
          </button>
        </div>

        <p
          v-if="scope === 'selected' && selectedLanguages.length === 0"
          class="px-1 text-[11px] text-[var(--ink-muted)] leading-snug"
        >
          {{ t.similarity.scopeSelectedEmpty }}
        </p>
        <div
          v-else-if="scope === 'selected' && selectedLangBadges.length > 0"
          class="px-1 flex flex-wrap items-center gap-1.5"
        >
          <span
            v-for="b in selectedLangBadges"
            :key="b.code"
            class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-[11px] font-medium text-[var(--ink-secondary)]"
          >
            <FlagIcon :code="b.flag" />
            <span>{{ b.name }}</span>
          </span>
          <span
            v-if="selectedLanguages.length > 3"
            class="font-mono text-[11px] text-[var(--ink-muted)]"
          >
            +{{ selectedLanguages.length - 3 }}
          </span>
        </div>

        <p
          v-if="!hasQuery && axes.length > 0"
          class="px-2.5 py-2 rounded-xl bg-[var(--accent-solar)]/10 border border-[var(--accent-solar)]/25 text-xs text-[var(--ink-secondary)] leading-snug"
        >
          {{ t.similarity.emptyHint }}
        </p>
      </div>
    </div>

    <!-- Native mobile bottom sheet for similarity options -->
    <LiquidGlassSheet
      v-if="isMobile"
      :open="open"
      :title="t.similarity.title"
      :subtitle="t.similarity.subtitle"
      :close-label="t.inspector.close"
      @close="setOpen(false)"
    >
      <div class="space-y-4">
        <div class="flex flex-col gap-2">
          <button
            v-for="item in axisItems"
            :key="item.id"
            type="button"
            role="checkbox"
            :aria-checked="axes.includes(item.id)"
            class="w-full p-3 rounded-xl border text-left flex items-start justify-between gap-2.5 transition-colors cursor-pointer"
            :class="
              axes.includes(item.id)
                ? 'border-[var(--accent-solar)]/55 bg-[var(--accent-solar)]/12'
                : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
            "
            @click="toggleAxis(item.id)"
          >
            <span class="flex items-start gap-2.5 min-w-0">
              <span
                class="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5"
                :class="
                  axes.includes(item.id)
                    ? 'bg-[var(--accent-solar)]/18 text-[var(--accent-solar)]'
                    : 'bg-[var(--bg-muted)] text-[var(--ink-secondary)]'
                "
              >
                <component :is="item.icon" class="w-4 h-4" />
              </span>
              <span class="min-w-0">
                <span class="block text-sm font-semibold text-[var(--ink-primary)]">
                  {{ item.label }}
                </span>
                <span class="block text-xs text-[var(--ink-muted)] leading-snug mt-0.5">
                  {{ item.desc }}
                </span>
              </span>
            </span>
            <span
              class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 mt-1 transition-colors"
              :class="
                axes.includes(item.id)
                  ? 'bg-[var(--accent-solar)] border-[var(--accent-solar)] text-[var(--ink-on-accent)]'
                  : 'border-[var(--border-strong)] bg-transparent'
              "
            >
              <Check v-if="axes.includes(item.id)" class="w-3.5 h-3.5 stroke-[3]" />
            </span>
          </button>
        </div>

        <div class="pt-3 border-t border-[var(--border-subtle)] space-y-2">
          <p class="px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
            {{ t.similarity.feelLabel }}
          </p>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              v-for="item in feelItems"
              :key="item.id"
              type="button"
              class="h-10 px-3 rounded-xl border text-xs font-semibold transition-colors cursor-pointer truncate"
              :class="
                soundFeel === item.id
                  ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] border-[var(--accent-solar)]/55'
                  : 'bg-[var(--bg-muted)]/70 text-[var(--ink-secondary)] border-[var(--border-subtle)]'
              "
              @click="setSoundFeel(item.id)"
            >
              {{ item.label }}
            </button>
          </div>
        </div>

        <div class="pt-3 border-t border-[var(--border-subtle)] space-y-2">
          <p class="px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
            {{ t.similarity.scopeLabel }}
          </p>
          <div class="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              class="h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              :class="
                scope === 'all'
                  ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] border-[var(--accent-solar)]/55'
                  : 'bg-[var(--bg-muted)]/70 text-[var(--ink-secondary)] border-[var(--border-subtle)]'
              "
              @click="setScope('all')"
            >
              <Globe class="w-4 h-4 text-[var(--accent-solar)] shrink-0" />
              <span class="truncate">{{ t.similarity.scopeAll }}</span>
            </button>
            <button
              type="button"
              class="h-10 px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              :class="
                scope === 'selected'
                  ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] border-[var(--accent-solar)]/55'
                  : 'bg-[var(--bg-muted)]/70 text-[var(--ink-secondary)] border-[var(--border-subtle)]'
              "
              @click="setScope('selected')"
            >
              <span class="truncate">{{ t.similarity.scopeSelected }}</span>
            </button>
          </div>
          <p
            v-if="!hasQuery && axes.length > 0"
            class="px-3 py-2.5 rounded-xl bg-[var(--accent-solar)]/10 border border-[var(--accent-solar)]/25 text-xs text-[var(--ink-secondary)] leading-snug"
          >
            {{ t.similarity.emptyHint }}
          </p>
        </div>
      </div>

      <template #footer>
        <div class="flex items-center justify-between gap-2.5">
          <button
            v-if="isActive"
            type="button"
            class="h-10 px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
            @click="clearAxes"
          >
            <RotateCcw class="w-3.5 h-3.5" />
            <span>{{ t.similarity.clear }}</span>
          </button>
          <button
            type="button"
            class="h-10 px-5 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold cursor-pointer ml-auto"
            @click="setOpen(false)"
          >
            {{ t.inspector.close }}
          </button>
        </div>
      </template>
    </LiquidGlassSheet>
  </div>
</template>

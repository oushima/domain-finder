<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, RotateCcw, Search, Sparkles, X } from '@lucide/vue'
import FlagIcon from './FlagIcon.vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { WORLD_LANGUAGES, getLocalizedLanguageName } from '../lib/languages'
import { MOTION, pressSpring, springTo } from '../lib/motion'
import { currentLocale, t } from '../i18n'
import type { StyleTone } from '../engine/suggest'

const props = withDefaults(
  defineProps<{
    tones: StyleTone[]
    languages: string[]
    fullWidthMobile?: boolean
  }>(),
  {
    fullWidthMobile: false,
  },
)

const emit = defineEmits<{
  'update:tones': [value: StyleTone[]]
  'update:languages': [value: string[]]
}>()

const open = ref(false)
const rendered = ref(false)
const isMobile = ref(false)
const filterText = ref('')
const rootRef = ref<HTMLDivElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLDivElement | null>(null)
const searchRef = ref<HTMLInputElement | null>(null)
const floatingStyle = ref<Record<string, string>>({})

const STYLE_TONES: StyleTone[] = ['solar', 'minimal', 'tech', 'nature', 'craft', 'playful']

const toneItems = computed(() =>
  STYLE_TONES.map((id) => ({
    id,
    label: t.value.vibes[id],
  })),
)

const languageItems = computed(() => {
  const loc = currentLocale.value
  return WORLD_LANGUAGES.map((lang) => {
    const localized = getLocalizedLanguageName(lang.code, loc)
    return {
      ...lang,
      localized,
      searchBlob:
        `${lang.code} ${lang.englishName} ${lang.nativeName} ${localized} ${lang.keywords}`.toLowerCase(),
    }
  })
})

const filteredTones = computed(() => {
  const q = filterText.value.trim().toLowerCase()
  if (!q) return toneItems.value
  return toneItems.value.filter(
    (item) => item.label.toLowerCase().includes(q) || item.id.includes(q),
  )
})

const filteredLanguages = computed(() => {
  const q = filterText.value.trim().toLowerCase()
  const list = q
    ? languageItems.value.filter((item) => item.searchBlob.includes(q))
    : languageItems.value
  // Bubble selected languages cleanly to the top when not actively filtering
  if (!q && props.languages.length > 0) {
    const selectedSet = new Set(props.languages)
    return [
      ...list.filter((l) => selectedSet.has(l.code)),
      ...list.filter((l) => !selectedSet.has(l.code)),
    ]
  }
  return list
})

const totalSelected = computed(() => props.tones.length + props.languages.length)

const triggerFlags = computed(() =>
  props.languages
    .slice(0, 2)
    .map((code) => WORLD_LANGUAGES.find((l) => l.code === code)?.flag)
    .filter((f): f is string => Boolean(f)),
)

const triggerSummary = computed(() => {
  if (totalSelected.value === 0) return t.value.vibes.any
  if (props.languages.length === 1 && props.tones.length === 0) {
    return getLocalizedLanguageName(props.languages[0], currentLocale.value)
  }
  if (props.tones.length === 1 && props.languages.length === 0) {
    return t.value.vibes[props.tones[0]]
  }
  if (props.languages.length >= 2 && props.tones.length === 0) {
    const first = getLocalizedLanguageName(props.languages[0], currentLocale.value)
    return `${first} +${props.languages.length - 1}`
  }
  const firstLabel =
    props.languages.length > 0
      ? getLocalizedLanguageName(props.languages[0], currentLocale.value)
      : t.value.vibes[props.tones[0]]
  return `${firstLabel} +${totalSelected.value - 1}`
})

function toggleTone(id: StyleTone): void {
  const exists = props.tones.includes(id)
  const next = exists ? props.tones.filter((x) => x !== id) : [...props.tones, id]
  emit('update:tones', next)
}

function toggleLanguage(code: string): void {
  const exists = props.languages.includes(code)
  const next = exists ? props.languages.filter((x) => x !== code) : [...props.languages, code]
  emit('update:languages', next)
}

function clearSelection(): void {
  emit('update:tones', [])
  emit('update:languages', [])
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
  const panelWidth = Math.min(352, vw - margin * 2)
  if (vw < 640) {
    // Center/clamp inside mobile viewport cleanly
    const targetLeft = Math.max(margin, Math.min(rect.right - panelWidth, vw - panelWidth - margin))
    const offsetLeft = targetLeft - rect.left
    floatingStyle.value = {
      left: `${Math.round(offsetLeft)}px`,
      right: 'auto',
      width: `${Math.round(panelWidth)}px`,
    }
    return
  }
  // Desktop: align right edge to trigger unless it overflows left edge
  if (rect.right - panelWidth < margin) {
    floatingStyle.value = { left: '0px', right: 'auto' }
  } else {
    floatingStyle.value = { right: '0px', left: 'auto' }
  }
}

async function setOpen(next: boolean): Promise<void> {
  if (next === open.value) return
  syncViewport()
  if (next) {
    filterText.value = ''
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
    // Focus search smoothly on desktop only (avoid popping iOS keyboard before user wants it)
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      window.setTimeout(() => searchRef.value?.focus(), 40)
    }
  } else {
    open.value = false
    if (menuRef.value && rendered.value) {
      await springTo(menuRef.value, { opacity: 0, scale: 0.96, y: -4 }, MOTION.snappy)
    }
    rendered.value = false
    filterText.value = ''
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

watch(filterText, () => {
  if (menuRef.value) {
    const list = menuRef.value.querySelector<HTMLElement>('[data-lang-scroll]')
    if (list) list.scrollTop = 0
  }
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
        totalSelected > 0
          ? 'border-[var(--accent-solar)]/60 bg-[var(--accent-solar)]/10 text-[var(--ink-primary)]'
          : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]',
        fullWidthMobile ? 'w-full sm:w-auto justify-between sm:justify-center' : '',
      ]"
      :aria-expanded="open"
      aria-haspopup="dialog"
      :aria-label="t.filters.vibe"
      @click="setOpen(!open)"
      @pointerdown="pressSpring(triggerRef, true)"
      @pointerup="pressSpring(triggerRef, false)"
      @pointerleave="pressSpring(triggerRef, false)"
    >
      <span class="inline-flex items-center gap-1.5 min-w-0">
        <span v-if="triggerFlags.length > 0" class="inline-flex items-center -space-x-1 shrink-0">
          <FlagIcon v-for="code in triggerFlags" :key="code" :code="code" />
        </span>
        <Sparkles v-else class="w-4 h-4 text-[var(--accent-solar)] shrink-0" />
        <span class="truncate max-w-[140px]">{{ triggerSummary }}</span>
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
      :aria-label="t.filters.vibe"
      class="liquid-glass absolute top-[calc(100%+8px)] z-50 rounded-[23px] p-2.5 w-[min(352px,calc(100vw-24px))]"
      :style="floatingStyle"
    >
      <!-- Search input (no trailing ellipsis) -->
      <div class="relative mb-2">
        <Search
          class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-muted)]"
        />
        <input
          ref="searchRef"
          v-model="filterText"
          type="text"
          autocapitalize="off"
          autocomplete="off"
          spellcheck="false"
          :placeholder="t.vibes.searchPlaceholder"
          class="w-full h-10 pl-9 pr-8 rounded-xl bg-[var(--bg-muted)]/90 border border-[var(--border-subtle)] text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
        />
        <button
          v-if="filterText"
          type="button"
          class="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          @click="filterText = ''"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Active selection bar / Auto tone header -->
      <div
        class="flex items-center justify-between gap-2 px-1.5 pb-2 mb-2 border-b border-[var(--border-subtle)]"
      >
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold transition-colors cursor-pointer"
          :class="
            totalSelected === 0
              ? 'bg-[var(--accent-solar)]/14 text-[var(--accent-solar)]'
              : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
          "
          @click="clearSelection"
        >
          <Sparkles v-if="totalSelected === 0" class="w-3 h-3" />
          <RotateCcw v-else class="w-3 h-3" />
          <span>{{ totalSelected === 0 ? t.vibes.any : t.vibes.resetAuto }}</span>
        </button>
        <span class="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
          {{
            totalSelected === 0
              ? `${WORLD_LANGUAGES.length} ${t.vibes.languagesCount}`
              : `${totalSelected} ${t.vibes.selectedCount}`
          }}
        </span>
      </div>

      <!-- Scrollable multiselect body -->
      <div data-lang-scroll class="max-h-[340px] overflow-y-auto no-scrollbar space-y-3 pr-0.5">
        <!-- Style / Tone multi-select pills -->
        <div v-if="filteredTones.length > 0" class="space-y-1.5">
          <p
            class="px-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]"
          >
            {{ t.vibes.sectionStyles }}
          </p>
          <div class="flex flex-wrap gap-1.5 px-0.5">
            <button
              v-for="item in filteredTones"
              :key="item.id"
              type="button"
              class="h-8 px-3 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer"
              :class="
                tones.includes(item.id)
                  ? 'border-[var(--accent-solar)]/60 bg-[var(--accent-solar)]/14 text-[var(--accent-solar)] font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
              "
              @click="toggleTone(item.id)"
            >
              <Check v-if="tones.includes(item.id)" class="w-3 h-3 shrink-0" />
              <span>{{ item.label }}</span>
            </button>
          </div>
        </div>

        <!-- All World Languages (multi-select with crisp vector SVG flags) -->
        <div v-if="filteredLanguages.length > 0" class="space-y-1">
          <p
            class="px-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]"
          >
            {{ t.vibes.sectionLanguages }}
          </p>
          <div class="flex flex-col gap-1">
            <button
              v-for="lang in filteredLanguages"
              :key="lang.code"
              type="button"
              role="option"
              :aria-selected="languages.includes(lang.code)"
              class="w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl text-left text-[13.5px] transition-colors cursor-pointer"
              :class="
                languages.includes(lang.code)
                  ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] font-semibold'
                  : 'text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
              "
              @click="toggleLanguage(lang.code)"
            >
              <span class="flex items-center gap-2.5 min-w-0">
                <FlagIcon :code="lang.flag" />
                <span class="truncate">{{ lang.localized }}</span>
                <span
                  v-if="lang.nativeName.toLowerCase() !== lang.localized.toLowerCase()"
                  class="text-xs text-[var(--ink-muted)] truncate"
                >
                  {{ lang.nativeName }}
                </span>
              </span>
              <span class="flex items-center gap-2 shrink-0">
                <span class="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                  {{ lang.code }}
                </span>
                <span
                  class="w-4.5 h-4.5 rounded-md border flex items-center justify-center transition-colors"
                  :class="
                    languages.includes(lang.code)
                      ? 'bg-[var(--accent-solar)] border-[var(--accent-solar)] text-[var(--ink-on-accent)]'
                      : 'border-[var(--border-strong)] bg-transparent'
                  "
                >
                  <Check v-if="languages.includes(lang.code)" class="w-3 h-3 stroke-[3]" />
                </span>
              </span>
            </button>
          </div>
        </div>

        <p
          v-if="filteredTones.length === 0 && filteredLanguages.length === 0"
          class="py-6 text-center text-xs text-[var(--ink-muted)]"
        >
          {{ t.results.emptyTitle }}
        </p>
      </div>
    </div>

    <!-- Native mobile bottom sheet for 6 style tones + 78 world languages -->
    <LiquidGlassSheet
      v-if="isMobile"
      :open="open"
      :title="t.filters.vibeTitle"
      :subtitle="t.filters.vibeSubtitle"
      :close-label="t.inspector.close"
      @close="setOpen(false)"
    >
      <div class="space-y-4">
        <div class="relative">
          <Search
            class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-muted)]"
          />
          <input
            v-model="filterText"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.vibes.searchPlaceholder"
            class="w-full h-11 pl-9 pr-9 rounded-xl bg-[var(--bg-muted)] border border-[var(--border-subtle)] text-base text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <button
            v-if="filterText"
            type="button"
            class="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
            @click="filterText = ''"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div v-if="filteredTones.length > 0" class="space-y-2">
          <p class="px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
            {{ t.vibes.sectionStyles }}
          </p>
          <div class="flex flex-wrap gap-2">
            <button
              v-for="item in filteredTones"
              :key="item.id"
              type="button"
              class="h-9 px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border transition-colors cursor-pointer"
              :class="
                tones.includes(item.id)
                  ? 'border-[var(--accent-solar)]/60 bg-[var(--accent-solar)]/14 text-[var(--accent-solar)] font-semibold'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-muted)]/60 text-[var(--ink-primary)]'
              "
              @click="toggleTone(item.id)"
            >
              <Check v-if="tones.includes(item.id)" class="w-3.5 h-3.5 shrink-0" />
              <span>{{ item.label }}</span>
            </button>
          </div>
        </div>

        <div v-if="filteredLanguages.length > 0" class="space-y-1.5">
          <p class="px-1 font-mono text-[10px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
            {{ t.vibes.sectionLanguages }}
          </p>
          <div class="flex flex-col gap-1">
            <button
              v-for="lang in filteredLanguages"
              :key="lang.code"
              type="button"
              role="option"
              :aria-selected="languages.includes(lang.code)"
              class="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm transition-colors cursor-pointer"
              :class="
                languages.includes(lang.code)
                  ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] font-semibold'
                  : 'text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
              "
              @click="toggleLanguage(lang.code)"
            >
              <span class="flex items-center gap-2.5 min-w-0">
                <FlagIcon :code="lang.flag" />
                <span class="truncate">{{ lang.localized }}</span>
                <span
                  v-if="lang.nativeName.toLowerCase() !== lang.localized.toLowerCase()"
                  class="text-xs text-[var(--ink-muted)] truncate"
                >
                  {{ lang.nativeName }}
                </span>
              </span>
              <span class="flex items-center gap-2 shrink-0">
                <span class="font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                  {{ lang.code }}
                </span>
                <span
                  class="w-5 h-5 rounded-md border flex items-center justify-center transition-colors"
                  :class="
                    languages.includes(lang.code)
                      ? 'bg-[var(--accent-solar)] border-[var(--accent-solar)] text-[var(--ink-on-accent)]'
                      : 'border-[var(--border-strong)] bg-transparent'
                  "
                >
                  <Check v-if="languages.includes(lang.code)" class="w-3.5 h-3.5 stroke-[3]" />
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>

      <template #footer>
        <div class="flex items-center justify-between gap-2.5">
          <button
            v-if="totalSelected > 0"
            type="button"
            class="h-10 px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-secondary)] inline-flex items-center gap-1.5 cursor-pointer"
            @click="clearSelection"
          >
            <RotateCcw class="w-3.5 h-3.5" />
            <span>{{ t.vibes.resetAuto }}</span>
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

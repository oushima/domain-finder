<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { Check, ChevronDown, Search, X } from '@lucide/vue'
import FlagIcon from './FlagIcon.vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { MOTION, pressSpring, springTo } from '../lib/motion'

export interface DropdownOption {
  value: string
  label: string
  mobileLabel?: string
  meta?: string
  flag?: string
  icon?: Component
  iconClass?: string
  keywords?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: DropdownOption[]
    label: string
    align?: 'left' | 'right'
    compact?: boolean
    hideLabelOnMobile?: boolean
    hideChevronOnMobile?: boolean
    fullWidthMobile?: boolean
    searchable?: boolean
    searchPlaceholder?: string
  }>(),
  {
    align: 'left',
    compact: false,
    hideLabelOnMobile: false,
    hideChevronOnMobile: false,
    fullWidthMobile: false,
    searchable: false,
    searchPlaceholder: 'Search',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const MAX_LIST_HEIGHT = 312

const open = ref(false)
const rendered = ref(false)
const isMobile = ref(false)
const filterText = ref('')
const rootRef = ref<HTMLDivElement | null>(null)
const menuRef = ref<HTMLDivElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const searchRef = ref<HTMLInputElement | null>(null)
const listWrapRef = ref<HTMLDivElement | null>(null)
const listInnerRef = ref<HTMLDivElement | null>(null)
const floatingStyle = ref<Record<string, string>>({})

const currentOption = computed(() => props.options.find((o) => o.value === props.modelValue))

const visibleOptions = computed(() => {
  const q = filterText.value.trim().toLowerCase()
  if (!props.searchable || !q) return props.options
  return props.options.filter(
    (o) =>
      o.label.toLowerCase().includes(q) ||
      o.value.toLowerCase().includes(q) ||
      (o.meta && o.meta.toLowerCase().includes(q)) ||
      (o.keywords && o.keywords.toLowerCase().includes(q)),
  )
})

const useMobileSheet = computed(() => props.searchable && isMobile.value)

function syncViewport(): void {
  if (typeof window === 'undefined') return
  isMobile.value = window.innerWidth < 640
}

function measureTargetHeight(): number {
  const inner = listInnerRef.value
  if (!inner) return 0
  return Math.min(MAX_LIST_HEIGHT, inner.scrollHeight)
}

function computeMenuPosition(): void {
  if (typeof window === 'undefined' || !triggerRef.value) {
    floatingStyle.value = {}
    return
  }
  const rect = triggerRef.value.getBoundingClientRect()
  const vw = window.innerWidth
  const margin = 12
  const desiredWidth = props.searchable
    ? Math.min(308, vw - margin * 2)
    : Math.min(224, vw - margin * 2)
  const top = Math.min(rect.bottom + 8, window.innerHeight - 160)

  if (vw < 640) {
    // On narrow mobile screens, anchor cleanly inside viewport bounds with 12px safe margins
    let left = props.align === 'right' ? rect.right - desiredWidth : rect.left
    left = Math.max(margin, Math.min(left, vw - desiredWidth - margin))
    floatingStyle.value = {
      position: 'fixed',
      top: `${Math.round(top)}px`,
      left: `${Math.round(left)}px`,
      width: `${Math.round(desiredWidth)}px`,
    }
  } else {
    floatingStyle.value = {}
  }
}

async function setOpen(next: boolean): Promise<void> {
  if (next === open.value) return
  syncViewport()
  open.value = next
  if (next) {
    filterText.value = ''
    if (useMobileSheet.value) {
      rendered.value = false
      return
    }
    computeMenuPosition()
    rendered.value = true
    await nextTick()
    if (listWrapRef.value) {
      listWrapRef.value.style.height = `${measureTargetHeight()}px`
    }
    if (menuRef.value) {
      springTo(menuRef.value, { scale: [0.92, 1], y: [-8, 0], opacity: [0.01, 1] }, MOTION.popover)
    }
    if (props.searchable && typeof window !== 'undefined' && window.innerWidth >= 768) {
      searchRef.value?.focus()
    }
  } else if (menuRef.value && rendered.value) {
    const ctrl = springTo(menuRef.value, { scale: 0.95, y: -4, opacity: 0 }, MOTION.snappy)
    await ctrl?.finished
    if (!open.value) rendered.value = false
  } else {
    rendered.value = false
  }
}

watch(
  () => filterText.value,
  async () => {
    if (!open.value || !listWrapRef.value) return
    const prevHeight = listWrapRef.value.getBoundingClientRect().height
    await nextTick()
    const nextHeight = measureTargetHeight()
    if (Math.abs(nextHeight - prevHeight) > 0.5) {
      springTo(listWrapRef.value, { height: [`${prevHeight}px`, `${nextHeight}px`] }, MOTION.crisp)
    }
  },
)

function selectOption(val: string): void {
  emit('update:modelValue', val)
  void setOpen(false)
}

function onDocClick(e: MouseEvent): void {
  if (!open.value || useMobileSheet.value || !rootRef.value) return
  if (!rootRef.value.contains(e.target as Node)) {
    void setOpen(false)
  }
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && open.value) {
    void setOpen(false)
    triggerRef.value?.focus()
  }
}

onMounted(() => {
  syncViewport()
  document.addEventListener('pointerdown', onDocClick)
  document.addEventListener('keydown', onKeydown)
  window.addEventListener('resize', syncViewport, { passive: true })
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocClick)
  document.removeEventListener('keydown', onKeydown)
  window.removeEventListener('resize', syncViewport)
})

watch(
  () => props.modelValue,
  () => {
    if (open.value) void setOpen(false)
  },
)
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
      class="inline-flex items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer select-none box-border shrink-0"
      :class="[
        compact
          ? hideLabelOnMobile
            ? 'h-9 w-9 md:h-9.5 md:w-auto md:px-2.5 lg:px-3 md:gap-1.5 text-[13px] font-medium max-[359px]:h-8.5 max-[359px]:w-8.5'
            : 'h-9 px-2.5 md:h-9.5 md:px-2.5 lg:px-3 gap-1.5 text-[13px] font-medium max-[359px]:h-8.5 max-[359px]:px-1.5 max-[359px]:gap-1'
          : 'h-[42px] px-3.5 sm:px-4 gap-1.5 sm:gap-2 text-sm font-medium',
        fullWidthMobile ? 'w-full sm:w-auto justify-between sm:justify-center' : '',
      ]"
      :aria-expanded="open"
      aria-haspopup="listbox"
      :aria-label="label"
      @click="setOpen(!open)"
      @pointerdown="pressSpring(triggerRef, true)"
      @pointerup="pressSpring(triggerRef, false)"
      @pointerleave="pressSpring(triggerRef, false)"
    >
      <span class="inline-flex items-center gap-1.5 min-w-0 max-[359px]:gap-1">
        <FlagIcon v-if="currentOption?.flag" :code="currentOption.flag" />
        <slot v-else name="icon" />
        <span
          v-if="currentOption?.mobileLabel"
          class="md:hidden font-mono text-xs font-semibold leading-none max-[359px]:text-[11px]"
        >
          {{ currentOption.mobileLabel }}
        </span>
        <span
          class="truncate max-w-[160px]"
          :class="hideLabelOnMobile || currentOption?.mobileLabel ? 'hidden md:inline' : ''"
        >
          {{ currentOption?.label ?? label }}
        </span>
      </span>
      <ChevronDown
        class="w-3.5 h-3.5 text-[var(--ink-muted)] transition-transform duration-200 shrink-0"
        :class="[
          open ? 'rotate-180 text-[var(--accent-solar)]' : '',
          hideLabelOnMobile || hideChevronOnMobile ? 'hidden md:inline' : '',
        ]"
      />
    </button>

    <div
      v-if="rendered && !useMobileSheet"
      ref="menuRef"
      role="listbox"
      :aria-label="label"
      class="liquid-glass absolute top-[calc(100%+8px)] z-50 rounded-[21px] p-2"
      :class="[
        align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left',
        searchable ? 'w-[min(340px,calc(100vw-24px))]' : 'min-w-[224px]',
      ]"
      :style="floatingStyle"
    >
      <!-- Optional inline search input -->
      <div v-if="searchable" class="relative mb-2">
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
          :placeholder="searchPlaceholder"
          class="w-full h-10 pl-9 pr-8 rounded-xl bg-[var(--bg-muted)]/90 border border-[var(--border-subtle)] text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
        />
        <button
          v-if="filterText"
          type="button"
          class="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
          @click="filterText = ''"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Spring-height morphing scroll viewport -->
      <div
        ref="listWrapRef"
        class="overflow-y-auto overscroll-contain will-change-[height]"
        :style="{ maxHeight: `${MAX_LIST_HEIGHT}px` }"
      >
        <div ref="listInnerRef" class="space-y-1">
          <button
            v-for="opt in visibleOptions"
            :key="opt.value"
            type="button"
            role="option"
            :aria-selected="opt.value === modelValue"
            class="w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-left text-sm transition-colors cursor-pointer"
            :class="
              opt.value === modelValue
                ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] font-semibold'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
            "
            @click="selectOption(opt.value)"
          >
            <span class="flex items-center gap-2.5 min-w-0">
              <FlagIcon v-if="opt.flag" :code="opt.flag" />
              <component
                :is="opt.icon"
                v-else-if="opt.icon"
                class="w-4 h-4 shrink-0"
                :class="opt.iconClass ?? 'text-[var(--ink-secondary)]'"
              />
              <span class="whitespace-nowrap font-medium text-[var(--ink-primary)]">
                {{ opt.label }}
              </span>
              <span v-if="opt.meta" class="font-mono text-xs text-[var(--ink-muted)] truncate">
                {{ opt.meta }}
              </span>
            </span>
            <Check
              v-if="opt.value === modelValue"
              class="w-4 h-4 text-[var(--accent-solar)] shrink-0"
            />
          </button>

          <p
            v-if="visibleOptions.length === 0"
            class="px-3 py-4 text-center text-sm text-[var(--ink-muted)]"
          >
            —
          </p>
        </div>
      </div>
    </div>

    <!-- Native mobile bottom-sheet picker for long searchable lists (e.g. 160+ world currencies) -->
    <LiquidGlassSheet v-if="useMobileSheet" :open="open" :title="label" @close="setOpen(false)">
      <div class="space-y-3">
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
            :placeholder="searchPlaceholder"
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

        <div class="space-y-1">
          <button
            v-for="opt in visibleOptions"
            :key="opt.value"
            type="button"
            role="option"
            :aria-selected="opt.value === modelValue"
            class="w-full flex items-center justify-between gap-2.5 px-3 py-3 rounded-xl text-left text-sm transition-colors cursor-pointer"
            :class="
              opt.value === modelValue
                ? 'bg-[var(--accent-solar)]/14 text-[var(--ink-primary)] font-semibold'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink-primary)]'
            "
            @click="selectOption(opt.value)"
          >
            <span class="flex items-center gap-2.5 min-w-0">
              <FlagIcon v-if="opt.flag" :code="opt.flag" />
              <component
                :is="opt.icon"
                v-else-if="opt.icon"
                class="w-4 h-4 shrink-0"
                :class="opt.iconClass ?? 'text-[var(--ink-secondary)]'"
              />
              <span class="whitespace-nowrap font-medium text-[var(--ink-primary)]">
                {{ opt.label }}
              </span>
              <span v-if="opt.meta" class="font-mono text-xs text-[var(--ink-muted)] truncate">
                {{ opt.meta }}
              </span>
            </span>
            <Check
              v-if="opt.value === modelValue"
              class="w-4 h-4 text-[var(--accent-solar)] shrink-0"
            />
          </button>

          <p
            v-if="visibleOptions.length === 0"
            class="px-3 py-6 text-center text-sm text-[var(--ink-muted)]"
          >
            —
          </p>
        </div>
      </div>
    </LiquidGlassSheet>
  </div>
</template>

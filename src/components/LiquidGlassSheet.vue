<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { X } from '@lucide/vue'
import { MOTION, springTo } from '../lib/motion'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    subtitle?: string
    eyebrow?: string
    mode?: 'sheet' | 'drawer'
    closeLabel?: string
  }>(),
  {
    subtitle: '',
    eyebrow: '',
    mode: 'sheet',
    closeLabel: 'Close',
  },
)

const emit = defineEmits<{
  close: []
}>()

const visible = ref(props.open)
const scrimRef = ref<HTMLDivElement | null>(null)
const panelRef = ref<HTMLDivElement | null>(null)

let dragStartY = 0
let dragDeltaY = 0
let dragging = false
let dragStartTime = 0

function isDesktop(): boolean {
  return typeof window !== 'undefined' && window.innerWidth >= 768
}

function lockScroll(lock: boolean): void {
  if (typeof document === 'undefined') return
  document.documentElement.style.overflow = lock ? 'hidden' : ''
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.open) {
    emit('close')
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      visible.value = true
      lockScroll(true)
      window.addEventListener('keydown', onKeydown)
      await nextTick()
      if (scrimRef.value) {
        springTo(scrimRef.value, { opacity: [0, 1] }, MOTION.snappy)
      }
      if (panelRef.value) {
        if (props.mode === 'drawer' && isDesktop()) {
          springTo(panelRef.value, { x: ['105%', '0%'], opacity: [0.6, 1] }, MOTION.sheet)
        } else if (isDesktop()) {
          springTo(
            panelRef.value,
            { scale: [0.94, 1], y: [14, 0], opacity: [0.2, 1] },
            MOTION.popover,
          )
        } else {
          springTo(panelRef.value, { y: ['104%', '0%'] }, MOTION.sheet)
        }
      }
    } else if (visible.value) {
      window.removeEventListener('keydown', onKeydown)
      const scCtrl = scrimRef.value ? springTo(scrimRef.value, { opacity: 0 }, MOTION.snappy) : null
      const panCtrl = panelRef.value
        ? props.mode === 'drawer' && isDesktop()
          ? springTo(panelRef.value, { x: '105%', opacity: 0.4 }, MOTION.snappy)
          : isDesktop()
            ? springTo(panelRef.value, { scale: 0.96, y: 10, opacity: 0 }, MOTION.snappy)
            : springTo(panelRef.value, { y: '104%' }, MOTION.snappy)
        : null
      await Promise.all([scCtrl?.finished, panCtrl?.finished].filter(Boolean))
      visible.value = false
      lockScroll(false)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  lockScroll(false)
})

function onPointerDown(e: PointerEvent): void {
  if (isDesktop()) return
  dragging = true
  dragStartY = e.clientY
  dragDeltaY = 0
  dragStartTime = performance.now()
  ;(e.currentTarget as HTMLElement)?.setPointerCapture?.(e.pointerId)
}

function onPointerMove(e: PointerEvent): void {
  if (!dragging || !panelRef.value) return
  const raw = e.clientY - dragStartY
  dragDeltaY = raw < 0 ? raw * 0.16 : raw
  panelRef.value.style.transform = `translate3d(0, ${dragDeltaY}px, 0)`
}

function onPointerUp(): void {
  if (!dragging || !panelRef.value) return
  dragging = false
  const elapsed = Math.max(1, performance.now() - dragStartTime)
  const velocity = (dragDeltaY / elapsed) * 1000
  if (dragDeltaY > 88 || velocity > 480) {
    emit('close')
  } else {
    springTo(panelRef.value, { y: 0 }, MOTION.sheet)
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      :aria-label="title"
    >
      <!-- Backdrop Scrim -->
      <div
        ref="scrimRef"
        class="fixed inset-0 bg-[var(--scrim-bg)] backdrop-blur-[2px]"
        @click="emit('close')"
      />

      <!-- Flexbox Positioning Shell (never collides with Motion transforms) -->
      <div
        class="fixed inset-0 z-10 pointer-events-none flex pt-[max(8px,var(--safe-top))] pb-[max(8px,var(--safe-bottom))] pl-[max(8px,var(--safe-left))] pr-[max(8px,var(--safe-right))]"
        :class="
          mode === 'drawer'
            ? 'items-end md:items-stretch justify-center md:justify-end md:p-3'
            : 'items-end md:items-center justify-center md:p-4'
        "
      >
        <div
          ref="panelRef"
          class="liquid-glass pointer-events-auto w-full flex flex-col overflow-hidden will-change-transform rounded-[30px] md:rounded-[28px] max-h-[calc(100dvh-max(24px,var(--safe-top))-16px)]"
          :class="
            mode === 'drawer'
              ? 'md:w-[min(456px,calc(100vw-24px))] md:max-h-full'
              : 'md:w-[min(560px,calc(100vw-32px))] md:max-h-[82dvh]'
          "
        >
          <!-- Mobile Grabber Handle -->
          <div
            class="md:hidden pt-2.5 pb-1 flex justify-center cursor-grab active:cursor-grabbing select-none"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          >
            <span class="w-10 h-1 rounded-full bg-[var(--ink-muted)]/40" />
          </div>

          <!-- Sticky Header (concentric 16px pad with curved-corner title inset) -->
          <div
            class="px-4 pt-2 md:pt-4 pb-3.5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
          >
            <div class="min-w-0 pl-2.5">
              <p
                v-if="eyebrow"
                class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--accent-solar)] mb-0.5"
              >
                {{ eyebrow }}
              </p>
              <h2 class="text-lg font-bold tracking-tight text-[var(--ink-primary)] truncate">
                {{ title }}
              </h2>
              <p v-if="subtitle" class="text-xs text-[var(--ink-secondary)] mt-0.5 leading-relaxed">
                {{ subtitle }}
              </p>
            </div>
            <button
              type="button"
              class="shrink-0 w-10 h-10 rounded-full flex items-center justify-center border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]/80 hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              :aria-label="closeLabel"
              @click="emit('close')"
            >
              <X class="w-[18px] h-[18px]" />
            </button>
          </div>

          <!-- Scrollable Content -->
          <div class="flex-1 overflow-y-auto overscroll-contain p-4">
            <slot />
          </div>

          <!-- Optional Sticky Footer -->
          <div
            v-if="$slots.footer"
            class="p-4 border-t border-[var(--border-subtle)] bg-[var(--bg-elevated)]/60"
          >
            <slot name="footer" />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

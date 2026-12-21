<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { RotateCcw } from '@lucide/vue'
import { MOTION, springTo } from '../lib/motion'

const props = defineProps<{
  open: boolean
  title: string
  message: string
  confirmLabel: string
  cancelLabel: string
}>()

const emit = defineEmits<{
  confirm: []
  cancel: []
}>()

const visible = ref(props.open)
const scrimRef = ref<HTMLDivElement | null>(null)
const cardRef = ref<HTMLDivElement | null>(null)

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.open) emit('cancel')
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      visible.value = true
      window.addEventListener('keydown', onKeydown)
      await nextTick()
      if (scrimRef.value) springTo(scrimRef.value, { opacity: [0, 1] }, MOTION.snappy)
      if (cardRef.value) {
        springTo(cardRef.value, { scale: [0.92, 1], y: [12, 0], opacity: [0.2, 1] }, MOTION.popover)
      }
    } else if (visible.value) {
      window.removeEventListener('keydown', onKeydown)
      const s = scrimRef.value ? springTo(scrimRef.value, { opacity: 0 }, MOTION.snappy) : null
      const c = cardRef.value
        ? springTo(cardRef.value, { scale: 0.95, y: 8, opacity: 0 }, MOTION.snappy)
        : null
      await Promise.all([s?.finished, c?.finished].filter(Boolean))
      visible.value = false
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="visible"
      class="fixed inset-0 z-[70]"
      role="alertdialog"
      aria-modal="true"
      :aria-label="title"
    >
      <div
        ref="scrimRef"
        class="fixed inset-0 bg-[var(--scrim-bg)] backdrop-blur-[2px]"
        @click="emit('cancel')"
      />
      <div class="fixed inset-0 z-10 pointer-events-none flex items-center justify-center p-4">
        <div
          ref="cardRef"
          class="liquid-glass pointer-events-auto w-full max-w-[400px] rounded-[29px] p-4 sm:p-5 space-y-5"
        >
          <div class="flex items-start gap-3.5 pl-1 pt-0.5">
            <div
              class="w-10 h-10 rounded-xl bg-[var(--accent-solar)]/14 text-[var(--accent-solar)] flex items-center justify-center shrink-0"
            >
              <RotateCcw class="w-5 h-5" />
            </div>
            <div class="space-y-1 min-w-0 pr-1">
              <h2 class="text-base font-bold text-[var(--ink-primary)]">{{ title }}</h2>
              <p class="text-sm text-[var(--ink-secondary)] leading-relaxed">{{ message }}</p>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2.5">
            <button
              type="button"
              class="h-10 px-4 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-sm font-semibold text-[var(--ink-primary)] transition-colors cursor-pointer"
              @click="emit('cancel')"
            >
              {{ cancelLabel }}
            </button>
            <button
              type="button"
              class="h-10 px-4 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold hover:opacity-92 transition-opacity cursor-pointer"
              @click="emit('confirm')"
            >
              {{ confirmLabel }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

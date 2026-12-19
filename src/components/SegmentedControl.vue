<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { MOTION, springTo } from '../lib/motion'

export interface SegmentItem {
  value: string
  label: string
  count?: number
}

const props = defineProps<{
  modelValue: string
  items: SegmentItem[]
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const trackRef = ref<HTMLDivElement | null>(null)
const thumbRef = ref<HTMLDivElement | null>(null)
const btnRefs = ref<Record<string, HTMLButtonElement | null>>({})
let resizeObserver: ResizeObserver | null = null

function setBtnRef(val: string, el: unknown): void {
  btnRefs.value[val] = el as HTMLButtonElement | null
}

function syncThumb(immediate = false): void {
  const activeBtn = btnRefs.value[props.modelValue]
  const thumb = thumbRef.value
  if (!activeBtn || !thumb) return
  const x = activeBtn.offsetLeft
  const width = activeBtn.offsetWidth
  if (immediate) {
    thumb.style.transform = `translate3d(${x}px, 0, 0)`
    thumb.style.width = `${width}px`
  } else {
    springTo(thumb, { x, width }, MOTION.snappy)
  }
}

onMounted(async () => {
  await nextTick()
  syncThumb(true)
  if (typeof ResizeObserver !== 'undefined' && trackRef.value) {
    resizeObserver = new ResizeObserver(() => syncThumb(true))
    resizeObserver.observe(trackRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

watch(
  () => [props.modelValue, props.items.map((i) => `${i.label}:${i.count ?? ''}`).join('|')],
  async () => {
    await nextTick()
    syncThumb(false)
  },
)
</script>

<template>
  <div
    ref="trackRef"
    role="tablist"
    class="relative flex w-full sm:inline-flex sm:w-auto items-center gap-1 h-[42px] p-[3px] rounded-full bg-[var(--bg-muted)] border border-[var(--border-subtle)] select-none shrink-0 box-border"
  >
    <div
      ref="thumbRef"
      aria-hidden="true"
      class="absolute top-[3px] bottom-[3px] left-0 rounded-full bg-[var(--bg-elevated)] shadow-xs border border-[var(--border-subtle)] pointer-events-none"
    />
    <button
      v-for="item in items"
      :key="item.value"
      :ref="(el) => setBtnRef(item.value, el)"
      type="button"
      role="tab"
      :aria-selected="modelValue === item.value"
      class="relative z-10 flex-1 sm:flex-none justify-center h-full px-3.5 rounded-full text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
      :class="
        modelValue === item.value
          ? 'text-[var(--ink-primary)] font-semibold'
          : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
      "
      @click="emit('update:modelValue', item.value)"
    >
      <span>{{ item.label }}</span>
      <span
        v-if="typeof item.count === 'number'"
        class="font-mono text-xs tabular-nums"
        :class="
          modelValue === item.value ? 'text-[var(--accent-solar)]' : 'text-[var(--ink-muted)]'
        "
      >
        {{ item.count }}
      </span>
    </button>
  </div>
</template>

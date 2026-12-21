<script setup lang="ts">
import { ref, watch } from 'vue'
import { MOTION, prefersReducedMotion, springTo } from '../lib/motion'

const props = withDefaults(
  defineProps<{
    active: boolean
    disabled?: boolean
    buttonClass?: string
    ariaLabel?: string
    title?: string
    type?: 'button' | 'submit'
  }>(),
  {
    disabled: false,
    buttonClass: '',
    ariaLabel: undefined,
    title: undefined,
    type: 'button',
  },
)

const emit = defineEmits<{
  click: [event: MouseEvent]
}>()

const btnRef = ref<HTMLButtonElement | null>(null)
const idleRef = ref<HTMLSpanElement | null>(null)
const activeRef = ref<HTMLSpanElement | null>(null)

function animateToggle(nextActive: boolean): void {
  if (prefersReducedMotion()) return
  if (btnRef.value) {
    springTo(btnRef.value, { scale: [0.95, 1] }, MOTION.heart)
  }
  const incoming = nextActive ? activeRef.value : idleRef.value
  const outgoing = nextActive ? idleRef.value : activeRef.value
  if (outgoing) {
    springTo(outgoing, { opacity: [1, 0], y: [0, -6], scale: [1, 0.96] }, MOTION.snappy)
  }
  if (incoming) {
    springTo(incoming, { opacity: [0, 1], y: [6, 0], scale: [0.96, 1] }, MOTION.popover)
  }
}

watch(
  () => props.active,
  (next, prev) => {
    if (next === prev) return
    animateToggle(next)
  },
)

function onClick(e: MouseEvent): void {
  if (props.active && !prefersReducedMotion() && btnRef.value) {
    springTo(btnRef.value, { scale: [0.95, 1] }, MOTION.snappy)
  }
  emit('click', e)
}
</script>

<template>
  <button
    ref="btnRef"
    :type="type"
    :disabled="disabled"
    :aria-label="ariaLabel"
    :title="title"
    class="overflow-hidden"
    :class="buttonClass"
    @click="onClick"
  >
    <span class="grid place-items-center">
      <span
        ref="idleRef"
        class="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        :class="active ? 'opacity-0 pointer-events-none' : 'opacity-100'"
        :aria-hidden="active"
      >
        <slot name="idle" />
      </span>
      <span
        ref="activeRef"
        class="col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        :class="active ? 'opacity-100' : 'opacity-0 pointer-events-none'"
        :aria-hidden="!active"
      >
        <slot name="active" />
      </span>
    </span>
  </button>
</template>

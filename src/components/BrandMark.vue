<script setup lang="ts">
import { useId } from 'vue'

defineProps<{
  size?: number
  scanning?: boolean
}>()

const uid = useId()
</script>

<template>
  <svg
    :width="size ?? 28"
    :height="size ?? 28"
    viewBox="0 0 64 64"
    fill="none"
    class="shrink-0 select-none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient
        :id="`sol-lit-${uid}`"
        x1="8"
        y1="6"
        x2="54"
        y2="56"
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stop-color="#FFD056" />
        <stop offset="52%" stop-color="#F7772C" />
        <stop offset="100%" stop-color="#DE4329" />
      </linearGradient>
      <linearGradient
        :id="`sol-shade-${uid}`"
        x1="14"
        y1="8"
        x2="56"
        y2="58"
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stop-color="#F79B34" />
        <stop offset="55%" stop-color="#E45322" />
        <stop offset="100%" stop-color="#BD2E22" />
      </linearGradient>
    </defs>
    <g :class="scanning ? 'animate-spin [animation-duration:5s] origin-center' : ''">
      <!-- Sculpted 8-ray faceted Solaris star matching Luminous White app icon -->
      <polygon points="32,6 27.9,22.2 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="32,6 36.1,22.2 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="47.4,16.6 36.1,22.2 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="47.4,16.6 41.8,27.9 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="58,32 41.8,27.9 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="58,32 41.8,36.1 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="47.4,47.4 41.8,36.1 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="47.4,47.4 36.1,41.8 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="32,58 36.1,41.8 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="32,58 27.9,41.8 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="16.6,47.4 27.9,41.8 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="16.6,47.4 22.2,36.1 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="6,32 22.2,36.1 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="6,32 22.2,27.9 32,32" :fill="`url(#sol-lit-${uid})`" />
      <polygon points="16.6,16.6 22.2,27.9 32,32" :fill="`url(#sol-shade-${uid})`" />
      <polygon points="16.6,16.6 27.9,22.2 32,32" :fill="`url(#sol-lit-${uid})`" />
    </g>
  </svg>
</template>

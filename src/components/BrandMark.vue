<script setup lang="ts">
import { useId } from 'vue'

defineProps<{
  size?: number
}>()

const uid = useId()
</script>

<template>
  <svg
    :width="size ?? 34"
    :height="size ?? 34"
    viewBox="0 0 64 64"
    fill="none"
    class="shrink-0 select-none"
    aria-hidden="true"
  >
    <defs>
      <linearGradient
        :id="`sol-lit-${uid}`"
        x1="4"
        y1="2"
        x2="58"
        y2="60"
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stop-color="#FFD056" />
        <stop offset="52%" stop-color="#F7772C" />
        <stop offset="100%" stop-color="#DE4329" />
      </linearGradient>
      <linearGradient
        :id="`sol-shade-${uid}`"
        x1="12"
        y1="4"
        x2="60"
        y2="62"
        gradientUnits="userSpaceOnUse"
      >
        <stop offset="0%" stop-color="#F79B34" />
        <stop offset="55%" stop-color="#E45322" />
        <stop offset="100%" stop-color="#BD2E22" />
      </linearGradient>
    </defs>
    <!-- Full-bleed sculpted 8-ray faceted Solaris star (rock-steady, zero spin) -->
    <polygon points="32,1.5 27.3,20.7 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="32,1.5 36.7,20.7 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="50.4,13.6 36.7,20.7 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="50.4,13.6 43.3,27.3 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="62.5,32 43.3,27.3 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="62.5,32 43.3,36.7 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="50.4,50.4 43.3,36.7 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="50.4,50.4 36.7,43.3 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="32,62.5 36.7,43.3 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="32,62.5 27.3,43.3 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="13.6,50.4 27.3,43.3 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="13.6,50.4 20.7,36.7 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="1.5,32 20.7,36.7 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="1.5,32 20.7,27.3 32,32" :fill="`url(#sol-lit-${uid})`" />
    <polygon points="13.6,13.6 20.7,27.3 32,32" :fill="`url(#sol-shade-${uid})`" />
    <polygon points="13.6,13.6 27.3,20.7 32,32" :fill="`url(#sol-lit-${uid})`" />
  </svg>
</template>

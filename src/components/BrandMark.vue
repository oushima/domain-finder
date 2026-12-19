<script setup lang="ts">
defineProps<{
  size?: number
  scanning?: boolean
}>()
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
    <g
      transform="translate(-4.5 -4.5) scale(1.14)"
      :class="scanning ? 'animate-spin [animation-duration:5s] origin-center' : ''"
    >
      <polygon points="31,29 22,10 30,24" fill="#FFD23F" />
      <polygon points="35,28 45,14 40,26" fill="#FFD23F" />
      <polygon points="29,35 18,47 26,38" fill="#FFD23F" />
      <path
        d="M31.2 26.5L22.5 9.2L19.4 17.5L27.5 29.0L15.2 20.6L18.8 27.6L25.6 31.2L8.0 31.5L13.5 36.8L26.8 34.4L14.8 42.6L23.0 41.2L17.4 53.6L26.2 46.8L30.2 38.4L30.1 55.6L35.4 50.8L34.4 39.2L41.8 54.4L44.6 46.4L38.4 37.8L51.0 46.0L46.4 38.8L39.8 34.5L56.2 35.0L52.6 29.8L39.6 30.8L51.4 25.0L44.8 22.8L37.4 28.4L45.8 12.2L38.4 14.0L34.0 26.2L34.2 12.4L29.8 16.6Z"
        fill="#EF6F26"
      />
    </g>
  </svg>
</template>

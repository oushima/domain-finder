<script setup lang="ts">
defineProps<{
  code: string
}>()
</script>

<template>
  <span
    class="fi inline-block shrink-0 rounded-[3px] shadow-[0_0_0_0.5px_rgba(0,0,0,0.16)] bg-cover bg-center select-none"
    :class="`fi-${code.toLowerCase()}`"
    style="width: 18px; height: 13px; line-height: 1"
    aria-hidden="true"
  />
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  size?: number
}>()

const base = import.meta.env.BASE_URL
</script>

<template>
  <img
    v-bind="$attrs"
    :src="`${base}solaris-favicon.png`"
    alt=""
    :width="props.size ?? 34"
    :height="props.size ?? 34"
    class="brand-icon-light shrink-0 select-none"
    aria-hidden="true"
  />
  <img
    v-bind="$attrs"
    :src="`${base}solaris-favicon-dark.png`"
    alt=""
    :width="props.size ?? 34"
    :height="props.size ?? 34"
    class="brand-icon-dark shrink-0 select-none"
    aria-hidden="true"
  />
</template>

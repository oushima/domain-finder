<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check, Plus, Sparkles } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import { DEFAULT_TLDS, SUPPORTED_TLDS, type TldCategory } from '../engine/tlds'
import { formatPrice } from '../lib/currency'
import { t } from '../i18n'

const props = defineProps<{
  open: boolean
  selected: string[]
}>()

const emit = defineEmits<{
  close: []
  'update:selected': [tlds: string[]]
}>()

const customInput = ref('')

const categories: TldCategory[] = ['popular', 'tech', 'creative', 'country', 'short']

const grouped = computed(() =>
  categories.map((cat) => ({
    id: cat,
    label: t.value.tldCategories[cat],
    items: SUPPORTED_TLDS.filter((item) => item.category === cat),
  })),
)

const customSelected = computed(() => {
  const known = new Set(SUPPORTED_TLDS.map((i) => i.ext))
  return props.selected.filter((ext) => !known.has(ext))
})

function toggle(ext: string): void {
  const exists = props.selected.includes(ext)
  if (exists) {
    if (props.selected.length === 1) return
    emit(
      'update:selected',
      props.selected.filter((item) => item !== ext),
    )
  } else {
    emit('update:selected', [...props.selected, ext])
  }
}

function addCustomTld(): void {
  const clean = customInput.value
    .trim()
    .toLowerCase()
    .replace(/^\.+/, '')
    .replace(/[^a-z0-9]/g, '')
  if (!clean || clean.length < 2 || clean.length > 24) return
  if (!props.selected.includes(clean)) {
    emit('update:selected', [...props.selected, clean])
  }
  customInput.value = ''
}

function selectPopular(): void {
  emit('update:selected', [...DEFAULT_TLDS])
}
</script>

<template>
  <LiquidGlassSheet
    :open="open"
    :eyebrow="t.filters.extensionsEyebrow"
    :title="t.filters.extensionsTitle"
    :subtitle="t.filters.extensionsSubtitle"
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div class="space-y-5">
      <!-- Add any custom TLD -->
      <form class="flex items-center gap-2" @submit.prevent="addCustomTld">
        <div class="relative flex-1">
          <span
            class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-[var(--accent-solar)]"
          >
            .
          </span>
          <input
            v-model="customInput"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.filters.customTldPlaceholder"
            class="w-full h-11 pl-7 pr-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
        </div>
        <button
          type="submit"
          class="h-11 px-4 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-92 transition-opacity cursor-pointer shrink-0"
        >
          <Plus class="w-4 h-4" />
          {{ t.filters.addTld }}
        </button>
      </form>

      <!-- Custom added TLDs -->
      <div v-if="customSelected.length > 0" class="flex flex-wrap gap-2">
        <button
          v-for="ext in customSelected"
          :key="ext"
          type="button"
          class="h-9 px-3 rounded-full bg-[var(--accent-solar)]/14 border border-[var(--accent-solar)]/40 text-xs font-mono font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1.5 cursor-pointer"
          @click="toggle(ext)"
        >
          <span>.{{ ext }}</span>
          <Check class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
        </button>
      </div>

      <!-- Categorized TLD Grid -->
      <div v-for="group in grouped" :key="group.id" class="space-y-2">
        <h3 class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]">
          {{ group.label }}
        </h3>
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            v-for="item in group.items"
            :key="item.ext"
            type="button"
            class="min-h-[48px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-all cursor-pointer"
            :class="
              selected.includes(item.ext)
                ? 'bg-[var(--accent-solar)]/12 border-[var(--accent-solar)]/55 text-[var(--ink-primary)] shadow-2xs'
                : 'bg-[var(--bg-elevated)]/70 border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
            "
            @click="toggle(item.ext)"
          >
            <span class="min-w-0">
              <span class="block font-mono text-sm font-semibold">.{{ item.ext }}</span>
              <span class="block font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                {{ formatPrice(item.wholesaleUsd) }}{{ t.results.perYear }}
              </span>
            </span>
            <span
              class="w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors"
              :class="
                selected.includes(item.ext)
                  ? 'bg-[var(--accent-solar)] text-[var(--ink-on-accent)]'
                  : 'border border-[var(--border-strong)]'
              "
            >
              <Check v-if="selected.includes(item.ext)" class="w-3 h-3 stroke-[2.8]" />
            </span>
          </button>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between gap-3">
        <button
          type="button"
          class="h-10 px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center gap-1.5 cursor-pointer"
          @click="selectPopular"
        >
          <Sparkles class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
          {{ t.filters.selectAllPopular }}
        </button>
        <button
          type="button"
          class="h-10 px-5 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold hover:opacity-92 transition-opacity cursor-pointer"
          @click="emit('close')"
        >
          {{ t.filters.applyRules }} ({{ selected.length }})
        </button>
      </div>
    </template>
  </LiquidGlassSheet>
</template>

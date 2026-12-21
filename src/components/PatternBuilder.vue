<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Bookmark, Check, Plus, RotateCcw, Trash2, Undo2 } from '@lucide/vue'
import LiquidGlassSheet from './LiquidGlassSheet.vue'
import MotionStateButton from './MotionStateButton.vue'
import {
  countActiveRules,
  createEmptyRules,
  type PatternRules,
  type PositionRule,
} from '../engine/patterns'
import type { FilterPreset } from '../lib/db'
import { MOTION, prefersReducedMotion, springTo } from '../lib/motion'
import { fmt, t } from '../i18n'

const props = defineProps<{
  open: boolean
  rules: PatternRules
  presets: FilterPreset[]
}>()

const emit = defineEmits<{
  close: []
  apply: [rules: PatternRules]
  savePreset: [name: string, rules: PatternRules]
  loadPreset: [preset: FilterPreset]
  deletePreset: [id: string]
}>()

const draft = ref<PatternRules>(createEmptyRules())
const containsRaw = ref('')
const excludesRaw = ref('')
const presetName = ref('')
const justSavedPreset = ref(false)
const resetSnapshot = ref<{
  draft: PatternRules
  containsRaw: string
  excludesRaw: string
} | null>(null)
const undoBannerRef = ref<HTMLDivElement | null>(null)
const undoRendered = ref(false)

function hydrateFromProps(): void {
  draft.value = {
    ...props.rules,
    contains: [...props.rules.contains],
    excludes: [...props.rules.excludes],
    positions: props.rules.positions.map((p) => ({ ...p })),
  }
  containsRaw.value = props.rules.contains.join(', ')
  excludesRaw.value = props.rules.excludes.join(', ')
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      hydrateFromProps()
      resetSnapshot.value = null
      undoRendered.value = false
    }
  },
  { immediate: true },
)

watch(resetSnapshot, async (val) => {
  if (val) {
    undoRendered.value = true
    await nextTick()
    if (undoBannerRef.value && !prefersReducedMotion()) {
      const h = undoBannerRef.value.scrollHeight
      springTo(undoBannerRef.value, { height: ['0px', `${h}px`], opacity: [0, 1] }, MOTION.crisp)
    }
  } else if (undoBannerRef.value && undoRendered.value) {
    if (!prefersReducedMotion()) {
      const h = undoBannerRef.value.offsetHeight
      const ctrl = springTo(
        undoBannerRef.value,
        { height: [`${h}px`, '0px'], opacity: [1, 0] },
        MOTION.snappy,
      )
      await ctrl?.finished
    }
    if (!resetSnapshot.value) undoRendered.value = false
  }
})

const positionChoices = computed(() => [
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
    index: n,
    label: fmt(t.value.patterns.posNth, { n }),
  })),
  ...[-1, -2, -3, -4].map((neg) => ({
    index: neg,
    label: fmt(t.value.patterns.posFromEnd, { n: Math.abs(neg) }),
  })),
])

function splitCsv(raw: string): string[] {
  return raw
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
}

function addPositionRule(): void {
  const usedIndexes = new Set(draft.value.positions.map((p) => p.index))
  let nextIndex = 1
  while (usedIndexes.has(nextIndex) && nextIndex < 10) nextIndex++
  draft.value.positions.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    index: nextIndex,
    value: '',
  })
}

function removePositionRule(id: string): void {
  draft.value.positions = draft.value.positions.filter((p) => p.id !== id)
}

function buildFinalRules(): PatternRules {
  return {
    ...draft.value,
    contains: splitCsv(containsRaw.value),
    excludes: splitCsv(excludesRaw.value),
    startsWith: draft.value.startsWith.trim().toLowerCase(),
    endsWith: draft.value.endsWith.trim().toLowerCase(),
    wildcard: draft.value.wildcard.trim(),
    positions: draft.value.positions
      .map((p: PositionRule) => ({ ...p, value: p.value.trim().toLowerCase() }))
      .filter((p) => p.value.length > 0),
    minLength: Math.max(0, Number(draft.value.minLength) || 0),
    maxLength: Math.max(0, Number(draft.value.maxLength) || 0),
  }
}

const activeCount = computed(() => {
  const built = buildFinalRules()
  return countActiveRules(built) + (built.singleWordOnly ? 1 : 0)
})

function resetAll(): void {
  const current = buildFinalRules()
  if (countActiveRules(current) === 0 && !current.singleWordOnly) return
  resetSnapshot.value = {
    draft: {
      ...draft.value,
      contains: [...draft.value.contains],
      excludes: [...draft.value.excludes],
      positions: draft.value.positions.map((p) => ({ ...p })),
    },
    containsRaw: containsRaw.value,
    excludesRaw: excludesRaw.value,
  }
  draft.value = createEmptyRules()
  containsRaw.value = ''
  excludesRaw.value = ''
}

function undoReset(): void {
  if (!resetSnapshot.value) return
  const prev = resetSnapshot.value
  resetSnapshot.value = null
  draft.value = prev.draft
  containsRaw.value = prev.containsRaw
  excludesRaw.value = prev.excludesRaw
}

function submitRules(): void {
  emit('apply', buildFinalRules())
  emit('close')
}

function handleSavePreset(): void {
  const clean = presetName.value.trim()
  if (!clean) return
  emit('savePreset', clean, buildFinalRules())
  presetName.value = ''
  justSavedPreset.value = true
  window.setTimeout(() => {
    justSavedPreset.value = false
  }, 1600)
}

function handleLoadPreset(preset: FilterPreset): void {
  emit('loadPreset', preset)
  emit('close')
}
</script>

<template>
  <LiquidGlassSheet
    :open="open"
    :eyebrow="t.filters.patternEyebrow"
    :title="t.filters.patternTitle"
    :subtitle="t.filters.patternSubtitle"
    :close-label="t.inspector.close"
    @close="emit('close')"
  >
    <div v-if="undoRendered" ref="undoBannerRef" class="overflow-hidden mb-3">
      <div
        class="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-muted)]/85 flex items-center justify-between gap-2.5"
      >
        <span class="text-xs font-medium text-[var(--ink-secondary)]">
          {{ t.filters.draftResetNotice }}
        </span>
        <button
          type="button"
          class="h-8 px-3 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--ink-primary)] inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
          @click="undoReset"
        >
          <Undo2 class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
          <span>{{ t.filters.undo }}</span>
        </button>
      </div>
    </div>

    <div class="space-y-6">
      <!-- 1. Must contain & Must not contain -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label class="block space-y-1.5">
          <span class="text-sm font-semibold text-[var(--ink-primary)]">
            {{ t.patterns.containsLabel }}
          </span>
          <input
            v-model="containsRaw"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.patterns.containsPlaceholder"
            class="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <span class="block text-xs leading-relaxed text-[var(--ink-muted)]">
            {{ t.patterns.containsSubtext }}
          </span>
        </label>

        <label class="block space-y-1.5">
          <span class="text-sm font-semibold text-[var(--ink-primary)]">
            {{ t.patterns.excludesLabel }}
          </span>
          <input
            v-model="excludesRaw"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.patterns.excludesPlaceholder"
            class="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <span class="block text-xs leading-relaxed text-[var(--ink-muted)]">
            {{ t.patterns.excludesSubtext }}
          </span>
        </label>
      </div>

      <!-- 2. Starts with & Ends with -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <label class="block space-y-1.5">
          <span class="text-sm font-semibold text-[var(--ink-primary)]">
            {{ t.patterns.startsWithLabel }}
          </span>
          <input
            v-model="draft.startsWith"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.patterns.startsWithPlaceholder"
            class="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <span class="block text-xs leading-relaxed text-[var(--ink-muted)]">
            {{ t.patterns.startsWithSubtext }}
          </span>
        </label>

        <label class="block space-y-1.5">
          <span class="text-sm font-semibold text-[var(--ink-primary)]">
            {{ t.patterns.endsWithLabel }}
          </span>
          <input
            v-model="draft.endsWith"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.patterns.endsWithPlaceholder"
            class="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <span class="block text-xs leading-relaxed text-[var(--ink-muted)]">
            {{ t.patterns.endsWithSubtext }}
          </span>
        </label>
      </div>

      <!-- 3. Exact Letter Positions (1st, 2nd, 3rd... Nth or from end) -->
      <div class="space-y-2.5 pt-1 border-t border-[var(--border-subtle)]">
        <div class="flex items-start justify-between gap-3">
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.patterns.positionsLabel }}
            </p>
            <p class="text-xs leading-relaxed text-[var(--ink-muted)] mt-0.5">
              {{ t.patterns.positionsSubtext }}
            </p>
          </div>
          <button
            type="button"
            class="h-9 px-3 rounded-full border border-[var(--border-strong)] bg-[var(--bg-elevated)] text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--accent-solar)] inline-flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
            @click="addPositionRule"
          >
            <Plus class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
            {{ t.patterns.addPosition }}
          </button>
        </div>

        <div v-if="draft.positions.length > 0" class="space-y-2">
          <div v-for="pos in draft.positions" :key="pos.id" class="flex items-center gap-2">
            <select
              v-model.number="pos.index"
              class="h-11 px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-medium text-[var(--ink-primary)] focus:outline-none focus:border-[var(--border-focus)] shrink-0"
            >
              <option v-for="choice in positionChoices" :key="choice.index" :value="choice.index">
                {{ choice.label }}
              </option>
            </select>
            <input
              v-model="pos.value"
              type="text"
              autocapitalize="off"
              autocomplete="off"
              spellcheck="false"
              maxlength="12"
              :placeholder="t.patterns.positionValuePlaceholder"
              class="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
            />
            <button
              type="button"
              class="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--status-taken-ink)] hover:bg-[var(--bg-hover)] cursor-pointer shrink-0"
              :aria-label="t.shortlist.remove"
              @click="removePositionRule(pos.id)"
            >
              <Trash2 class="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <!-- 4. Length range & Wildcard/Phonetic Mask -->
      <div
        class="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 border-t border-[var(--border-subtle)]"
      >
        <div class="space-y-1.5">
          <span class="text-sm font-semibold text-[var(--ink-primary)]">
            {{ t.patterns.lengthLabel }}
          </span>
          <div class="grid grid-cols-2 gap-2">
            <input
              v-model.number="draft.minLength"
              type="number"
              min="0"
              max="30"
              :placeholder="t.patterns.minLen"
              class="w-full h-11 px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono tabular-nums text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
            />
            <input
              v-model.number="draft.maxLength"
              type="number"
              min="0"
              max="63"
              :placeholder="t.patterns.maxLen"
              class="w-full h-11 px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono tabular-nums text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
            />
          </div>
          <span class="block text-xs leading-relaxed text-[var(--ink-muted)]">
            {{ t.patterns.lengthSubtext }}
          </span>
        </div>

        <label class="block space-y-1.5">
          <span class="text-sm font-semibold text-[var(--ink-primary)]">
            {{ t.patterns.wildcardLabel }}
          </span>
          <input
            v-model="draft.wildcard"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.patterns.wildcardPlaceholder"
            class="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-sm font-mono text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <span class="block text-xs leading-relaxed text-[var(--ink-muted)]">
            {{ t.patterns.wildcardSubtext }}
          </span>
        </label>
      </div>

      <!-- 5. Clean style toggles -->
      <div class="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
        <button
          type="button"
          role="switch"
          :aria-checked="draft.singleWordOnly"
          class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
          :class="
            draft.singleWordOnly
              ? 'bg-[var(--accent-solar)]/10 border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/70 border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
          "
          @click="draft.singleWordOnly = !draft.singleWordOnly"
        >
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.patterns.singleWordLabel }}
            </p>
            <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {{ t.patterns.singleWordSubtext }}
            </p>
          </div>
          <span
            class="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
            :class="
              draft.singleWordOnly
                ? 'bg-[var(--accent-solar)]'
                : 'bg-[var(--bg-muted)] border border-[var(--border-strong)]'
            "
          >
            <span
              class="w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200"
              :class="draft.singleWordOnly ? 'translate-x-5' : 'translate-x-0'"
            />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          :aria-checked="draft.realWordsOnly"
          class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
          :class="
            draft.realWordsOnly
              ? 'bg-[var(--accent-solar)]/10 border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/70 border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
          "
          @click="
            () => {
              draft.realWordsOnly = !draft.realWordsOnly
              draft.wordOrigin = draft.realWordsOnly ? 'dictionary' : 'any'
            }
          "
        >
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.patterns.realWordsLabel }}
            </p>
            <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {{ t.patterns.realWordsSubtext }}
            </p>
          </div>
          <span
            class="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
            :class="
              draft.realWordsOnly
                ? 'bg-[var(--accent-solar)]'
                : 'bg-[var(--bg-muted)] border border-[var(--border-strong)]'
            "
          >
            <span
              class="w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200"
              :class="draft.realWordsOnly ? 'translate-x-5' : 'translate-x-0'"
            />
          </span>
        </button>

        <div
          class="p-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/70 space-y-2.5"
        >
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.filters.definitionFilterLabel }}
            </p>
            <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {{ t.filters.definitionFilterSubtext }}
            </p>
          </div>
          <div class="grid grid-cols-3 gap-1.5">
            <button
              v-for="opt in [
                { id: 'any' as const, label: t.filters.definitionFilterAny },
                { id: 'defined' as const, label: t.filters.definitionFilterDefined },
                { id: 'undefined' as const, label: t.filters.definitionFilterUndefined },
              ]"
              :key="opt.id"
              type="button"
              class="h-9 px-2 rounded-lg border text-xs font-semibold transition-colors cursor-pointer truncate"
              :class="
                draft.definitionFilter === opt.id
                  ? 'bg-[var(--accent-solar)]/14 border-[var(--accent-solar)]/60 text-[var(--ink-primary)]'
                  : 'bg-[var(--bg-muted)]/60 border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
              "
              @click="draft.definitionFilter = opt.id"
            >
              {{ opt.label }}
            </button>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          :aria-checked="draft.dnaMatch"
          class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
          :class="
            draft.dnaMatch
              ? 'bg-[var(--accent-solar)]/10 border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/70 border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
          "
          @click="draft.dnaMatch = !draft.dnaMatch"
        >
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.patterns.dnaMatchLabel }}
            </p>
            <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {{ t.patterns.dnaMatchSubtext }}
            </p>
          </div>
          <span
            class="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
            :class="
              draft.dnaMatch
                ? 'bg-[var(--accent-solar)]'
                : 'bg-[var(--bg-muted)] border border-[var(--border-strong)]'
            "
          >
            <span
              class="w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200"
              :class="draft.dnaMatch ? 'translate-x-5' : 'translate-x-0'"
            />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          :aria-checked="draft.lettersOnly"
          class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
          :class="
            draft.lettersOnly
              ? 'bg-[var(--accent-solar)]/10 border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/70 border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
          "
          @click="draft.lettersOnly = !draft.lettersOnly"
        >
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.patterns.lettersOnlyLabel }}
            </p>
            <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {{ t.patterns.lettersOnlySubtext }}
            </p>
          </div>
          <span
            class="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
            :class="
              draft.lettersOnly
                ? 'bg-[var(--accent-solar)]'
                : 'bg-[var(--bg-muted)] border border-[var(--border-strong)]'
            "
          >
            <span
              class="w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200"
              :class="draft.lettersOnly ? 'translate-x-5' : 'translate-x-0'"
            />
          </span>
        </button>

        <button
          type="button"
          role="switch"
          :aria-checked="draft.pronounceableOnly"
          class="w-full p-3 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
          :class="
            draft.pronounceableOnly
              ? 'bg-[var(--accent-solar)]/10 border-[var(--accent-solar)]/45'
              : 'bg-[var(--bg-elevated)]/70 border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
          "
          @click="draft.pronounceableOnly = !draft.pronounceableOnly"
        >
          <div>
            <p class="text-sm font-semibold text-[var(--ink-primary)]">
              {{ t.patterns.pronounceableLabel }}
            </p>
            <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
              {{ t.patterns.pronounceableSubtext }}
            </p>
          </div>
          <span
            class="w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center"
            :class="
              draft.pronounceableOnly
                ? 'bg-[var(--accent-solar)]'
                : 'bg-[var(--bg-muted)] border border-[var(--border-strong)]'
            "
          >
            <span
              class="w-5 h-5 rounded-full bg-white shadow-xs transition-transform duration-200"
              :class="draft.pronounceableOnly ? 'translate-x-5' : 'translate-x-0'"
            />
          </span>
        </button>
      </div>

      <!-- 6. Saved Filter Presets (Browser IndexedDB) -->
      <div class="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
        <div>
          <p class="text-xs font-semibold text-[var(--ink-primary)] flex items-center gap-1.5">
            <Bookmark class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
            {{ t.presets.title }}
          </p>
          <p class="text-xs text-[var(--ink-muted)] mt-0.5 leading-relaxed">
            {{ t.presets.subtitle }}
          </p>
        </div>

        <form class="flex items-center gap-2" @submit.prevent="handleSavePreset">
          <input
            v-model="presetName"
            type="text"
            maxlength="40"
            :placeholder="t.presets.namePlaceholder"
            class="flex-1 min-w-0 h-10 px-3 rounded-xl bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none focus:border-[var(--border-focus)]"
          />
          <MotionStateButton
            type="submit"
            :active="justSavedPreset"
            :disabled="!presetName.trim() && !justSavedPreset"
            button-class="h-10 px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center disabled:opacity-45 transition-colors cursor-pointer shrink-0"
            :class="
              justSavedPreset
                ? 'border-[var(--status-avail-border)] bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-elevated)] hover:border-[var(--accent-solar)] text-[var(--ink-primary)]'
            "
          >
            <template #idle>
              <Bookmark class="w-3.5 h-3.5 text-[var(--accent-solar)] shrink-0" />
              <span>{{ t.presets.saveButton }}</span>
            </template>
            <template #active>
              <Check class="w-3.5 h-3.5 shrink-0" />
              <span>{{ t.presets.savedNotice }}</span>
            </template>
          </MotionStateButton>
        </form>

        <div v-if="presets.length > 0" class="flex flex-wrap gap-2">
          <div
            v-for="preset in presets"
            :key="preset.id"
            class="inline-flex items-center rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/50 transition-colors overflow-hidden"
          >
            <button
              type="button"
              class="h-8 pl-3 pr-2 text-xs font-medium text-[var(--ink-primary)] cursor-pointer"
              @click="handleLoadPreset(preset)"
            >
              {{ preset.name }}
            </button>
            <button
              type="button"
              class="h-8 w-7 flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--status-taken-ink)] hover:bg-[var(--bg-hover)] cursor-pointer"
              :aria-label="t.presets.deletePreset"
              @click="emit('deletePreset', preset.id)"
            >
              <Trash2 class="w-3 h-3" />
            </button>
          </div>
        </div>

        <p class="text-[11px] text-[var(--ink-muted)]">
          {{ t.presets.autoSavedHint }}
        </p>
      </div>
    </div>

    <template #footer>
      <div class="flex items-center justify-between gap-3">
        <MotionStateButton
          :active="Boolean(resetSnapshot)"
          button-class="h-10 px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] inline-flex items-center justify-center cursor-pointer transition-colors"
          @click="resetSnapshot ? undoReset() : resetAll()"
        >
          <template #idle>
            <RotateCcw class="w-3.5 h-3.5 shrink-0" />
            <span>{{ t.filters.reset }}</span>
          </template>
          <template #active>
            <Undo2 class="w-3.5 h-3.5 text-[var(--accent-solar)] shrink-0" />
            <span>{{ t.filters.undo }}</span>
          </template>
        </MotionStateButton>
        <button
          type="button"
          class="h-10 px-5 rounded-xl bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-sm font-semibold hover:opacity-92 transition-opacity cursor-pointer"
          @click="submitRules"
        >
          {{ t.filters.applyRules }}
          <span v-if="activeCount > 0" class="ml-1 font-mono">({{ activeCount }})</span>
        </button>
      </div>
    </template>
  </LiquidGlassSheet>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ArrowUpDown,
  BookOpen,
  Check,
  Coins,
  Download,
  Globe,
  Heart,
  Languages,
  Monitor,
  Moon,
  RefreshCw,
  RotateCcw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Type,
  Wand2,
  X,
} from '@lucide/vue'
import BrandMark from './components/BrandMark.vue'
import ConfirmModal from './components/ConfirmModal.vue'
import DomainInspector from './components/DomainInspector.vue'
import DomainRow from './components/DomainRow.vue'
import DropdownMenu, { type DropdownOption } from './components/DropdownMenu.vue'
import ExactMatchCard from './components/ExactMatchCard.vue'
import ExtensionsSheet from './components/ExtensionsSheet.vue'
import HalftoneSun from './components/HalftoneSun.vue'
import InstallGuideModal from './components/InstallGuideModal.vue'
import LegalPage from './components/LegalPage.vue'
import MobileActionBar from './components/MobileActionBar.vue'
import MotionStateButton from './components/MotionStateButton.vue'
import PatternBuilder from './components/PatternBuilder.vue'
import SegmentedControl from './components/SegmentedControl.vue'
import ShortcutsModal from './components/ShortcutsModal.vue'
import ShortlistDrawer from './components/ShortlistDrawer.vue'
import SimilarityMenu from './components/SimilarityMenu.vue'
import ToneLanguageMenu from './components/ToneLanguageMenu.vue'
import TopPicksStrip from './components/TopPicksStrip.vue'
import {
  countActiveRules,
  createEmptyRules,
  extractExplicitTld,
  hasAnyRules,
  resolveWordOrigin,
  sanitizeStem,
  type DefinitionFilter,
  type PatternRules,
  type SoundFeel,
  type WordOrigin,
} from './engine/patterns'
import { runDomainScan, type DomainResult } from './engine/scanner'
import type { StyleTone, VibeId } from './engine/suggest'
import { DEFAULT_TLDS } from './engine/tlds'
import { currentLocale, fmt, LOCALES, setLocale, t, type Locale } from './i18n'
import {
  currencyMode,
  detectedCurrency,
  getCurrencyFlag,
  refreshExchangeRates,
  setCurrency,
  supportedCurrencies,
  type CurrencyMode,
} from './lib/currency'
import {
  deletePresetDb,
  listPresetsDb,
  loadRecentDb,
  loadShortlistDb,
  loadWorkspaceState,
  savePresetDb,
  saveRecentDb,
  saveShortlistDb,
  saveWorkspaceState,
  type FilterPreset,
} from './lib/db'
import { batchCheckDefinitions } from './lib/definitions'
import { MOTION, springTo } from './lib/motion'
import { buildShareUrl, parseShareUrl } from './lib/shareUrl'
import type { SimilarityAxis, SimilarityLangScope } from './lib/similarity'
import { resolvedTheme, setTheme, themeMode, type ThemeMode } from './lib/theme'
import { updateAvailable, watchBuildUpdates } from './lib/version'

// Core Search & Filter State
const query = ref('')
const selectedTlds = ref<string[]>([...DEFAULT_TLDS])
const rules = ref<PatternRules>(createEmptyRules())
const selectedTones = ref<StyleTone[]>([])
const selectedLanguages = ref<string[]>([])
const similarityAxes = ref<SimilarityAxis[]>([])
const similarityScope = ref<SimilarityLangScope>('all')
const vibe = computed<VibeId>(() => selectedTones.value[0] ?? 'any')
const availabilityFilter = ref<'all' | 'available' | 'taken'>('all')
const sortBy = ref<'best' | 'shortest' | 'price'>('best')
const scanWave = ref(0)
const isScanningMore = ref(false)

// Live Scan State
const results = ref<DomainResult[]>([])
const lastTopPicks = ref<DomainResult[]>([])
const isScanning = ref(false)
const showStopButton = ref(false)
const isCheckingDefinitions = ref(false)
const hasSearched = ref(false)
const searchFocused = ref(false)
const scrolled = ref(false)

// Overlays & Sheets
const extensionsOpen = ref(false)
const patternOpen = ref(false)
const shortlistOpen = ref(false)
const shortcutsOpen = ref(false)
const installGuideOpen = ref(false)
const resetConfirmOpen = ref(false)
const inspectedDomain = ref<DomainResult | null>(null)
const shareCopied = ref(false)
const activeLegalPage = ref<'privacy' | 'terms' | null>(null)

function readLegalPageFromUrl(): 'privacy' | 'terms' | null {
  try {
    const p = new URLSearchParams(location.search).get('page')
    if (p === 'privacy' || p === 'terms') return p
  } catch {
    /* Ignore malformed URLs. */
  }
  return null
}

function openLegalPage(page: 'privacy' | 'terms'): void {
  activeLegalPage.value = page
  try {
    const url = new URL(location.href)
    url.searchParams.set('page', page)
    window.history.pushState({ page }, '', url.toString())
  } catch {
    /* Fallback to state-only navigation. */
  }
}

function closeLegalPage(): void {
  activeLegalPage.value = null
  try {
    const url = new URL(location.href)
    url.searchParams.delete('page')
    window.history.pushState({}, '', url.toString())
  } catch {
    /* Fallback cleanly. */
  }
}

function onPopState(): void {
  activeLegalPage.value = readLegalPageFromUrl()
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}
const installPrompt = ref<InstallPromptEvent | null>(null)

// Persisted Shortlist, Recent Searches & Saved Filter Presets (Browser IndexedDB)
const shortlist = ref<DomainResult[]>([])
const recentQueries = ref<string[]>([])
const savedPresets = ref<FilterPreset[]>([])
let workspaceHydrated = false

// DOM refs for Motion v15
const searchInputRef = ref<HTMLInputElement | null>(null)
const searchBoxRef = ref<HTMLFormElement | null>(null)
const scanRibbonRef = ref<HTMLDivElement | null>(null)

let activeAbort: AbortController | null = null
let defEnrichAbort: AbortController | null = null
let defEnrichTimer: number | null = null
let scanGen = 0
let stoppedByUser = false
let debounceTimer: number | null = null
let stopBtnTimer: number | null = null
let updateWatcher: ReturnType<typeof watchBuildUpdates> | null = null

const isStoppable = computed(() => showStopButton.value || isCheckingDefinitions.value)

const savedSet = computed(() => new Set(shortlist.value.map((i) => i.domain)))

const activePatternCount = computed(() => countActiveRules(rules.value))

const doneCount = computed(() => results.value.filter((r) => r.status !== 'checking').length)
const availableCount = computed(() => results.value.filter((r) => r.status === 'available').length)
const takenCount = computed(() => results.value.filter((r) => r.status === 'taken').length)

const exactResult = computed<DomainResult | null>(() => {
  const stem = sanitizeStem(query.value)
  if (!stem || query.value.includes(',')) return null
  const explicitTld = extractExplicitTld(query.value)
  const targetTld = explicitTld ?? selectedTlds.value[0] ?? 'com'
  return (
    results.value.find((r) => r.stem === stem && r.tld === targetTld) ??
    results.value.find((r) => r.isExact) ??
    null
  )
})

const similarAvailable = computed<DomainResult[]>(() => {
  const exact = exactResult.value
  return results.value
    .filter((r) => r.status === 'available' && (!exact || r.domain !== exact.domain))
    .sort((a, b) => b.score - a.score)
    .slice(0, 6)
})

function matchesDefinitionFilter(item: DomainResult): boolean {
  const mode = rules.value.definitionFilter
  if (mode === 'defined') return item.hasDefinition === true
  if (mode === 'undefined') return item.hasDefinition === false
  return true
}

const topPicks = computed<DomainResult[]>(() => {
  const exact = exactResult.value
  const fresh = results.value
    .filter(
      (r) =>
        r.status === 'available' &&
        (!exact || r.domain !== exact.domain) &&
        matchesDefinitionFilter(r),
    )
    .sort((a, b) => b.score - a.score)
  if (fresh.length > 0) return fresh
  // Keep previous top picks smoothly during rapid typing so the page never collapses/jumps
  return isScanning.value || isCheckingDefinitions.value ? lastTopPicks.value : []
})

watch(topPicks, (val) => {
  if (val.length > 0 && !isScanning.value) {
    lastTopPicks.value = val
  } else if (val.length > 0) {
    lastTopPicks.value = val
  }
})

const filteredResults = computed<DomainResult[]>(() => {
  let list = results.value.filter(matchesDefinitionFilter)
  if (availabilityFilter.value === 'available') {
    list = list.filter((r) => r.status === 'available')
  } else if (availabilityFilter.value === 'taken') {
    list = list.filter((r) => r.status === 'taken')
  } else {
    // Show every verified domain + at most 10 currently checking rows so 200+ unchecked placeholders don't bloat the list
    let checkingShown = 0
    list = list.filter((r) => {
      if (r.status !== 'checking') return true
      checkingShown++
      return checkingShown <= 10
    })
  }

  list.sort((a, b) => {
    if (sortBy.value === 'shortest') {
      const diff = a.stem.length - b.stem.length
      if (diff !== 0) return diff
      return b.score - a.score
    }
    if (sortBy.value === 'price') {
      const diff = a.wholesaleUsd - b.wholesaleUsd
      if (diff !== 0) return diff
      return b.score - a.score
    }
    // Default 'best': available first, then exact, then highest brandability score
    const statusWeight = (s: DomainResult['status']) =>
      s === 'available' ? 3 : s === 'checking' ? 2 : s === 'taken' ? 1 : 0
    const sw = statusWeight(b.status) - statusWeight(a.status)
    if (sw !== 0) return sw
    if (a.isExact !== b.isExact) return a.isExact ? -1 : 1
    return b.score - a.score
  })
  return list
})

const tldSummaryLabel = computed(() => {
  if (selectedTlds.value.length <= 2) {
    return selectedTlds.value.map((e) => `.${e}`).join(' ')
  }
  return `.${selectedTlds.value[0]} .${selectedTlds.value[1]} +${selectedTlds.value.length - 2}`
})

interface ActiveChip {
  id: string
  label: string
  remove: () => void
}

const activeRuleChips = computed<ActiveChip[]>(() => {
  const chips: ActiveChip[] = []
  const r = rules.value
  r.contains.forEach((v, idx) => {
    chips.push({
      id: `contains-${idx}-${v}`,
      label: fmt(t.value.patterns.chipContains, { v }),
      remove: () => {
        rules.value.contains = rules.value.contains.filter((_, i) => i !== idx)
        triggerScan()
      },
    })
  })
  r.excludes.forEach((v, idx) => {
    chips.push({
      id: `excludes-${idx}-${v}`,
      label: fmt(t.value.patterns.chipExcludes, { v }),
      remove: () => {
        rules.value.excludes = rules.value.excludes.filter((_, i) => i !== idx)
        triggerScan()
      },
    })
  })
  if (r.startsWith) {
    chips.push({
      id: `starts-${r.startsWith}`,
      label: fmt(t.value.patterns.chipStarts, { v: r.startsWith }),
      remove: () => {
        rules.value.startsWith = ''
        triggerScan()
      },
    })
  }
  if (r.endsWith) {
    chips.push({
      id: `ends-${r.endsWith}`,
      label: fmt(t.value.patterns.chipEnds, { v: r.endsWith }),
      remove: () => {
        rules.value.endsWith = ''
        triggerScan()
      },
    })
  }
  r.positions.forEach((p) => {
    chips.push({
      id: `pos-${p.id}`,
      label:
        p.index > 0
          ? fmt(t.value.patterns.chipPos, { n: p.index, v: p.value })
          : fmt(t.value.patterns.chipPosEnd, { n: Math.abs(p.index), v: p.value }),
      remove: () => {
        rules.value.positions = rules.value.positions.filter((x) => x.id !== p.id)
        triggerScan()
      },
    })
  })
  if (r.minLength > 0 || r.maxLength > 0) {
    chips.push({
      id: 'len',
      label: fmt(t.value.patterns.chipLen, {
        min: r.minLength || 1,
        max: r.maxLength || '∞',
      }),
      remove: () => {
        rules.value.minLength = 0
        rules.value.maxLength = 0
        triggerScan()
      },
    })
  }
  if (r.wildcard) {
    chips.push({
      id: `mask-${r.wildcard}`,
      label: fmt(t.value.patterns.chipMask, { v: r.wildcard }),
      remove: () => {
        rules.value.wildcard = ''
        triggerScan()
      },
    })
  }
  if (r.lettersOnly) {
    chips.push({
      id: 'letters',
      label: t.value.patterns.chipLetters,
      remove: () => {
        rules.value.lettersOnly = false
        triggerScan()
      },
    })
  }
  if (r.pronounceableOnly) {
    chips.push({
      id: 'pronounce',
      label: t.value.patterns.chipPronounceable,
      remove: () => {
        rules.value.pronounceableOnly = false
        triggerScan()
      },
    })
  }
  const activeOrigin = resolveWordOrigin(r)
  if (activeOrigin === 'dictionary') {
    chips.push({
      id: 'real-words',
      label: t.value.patterns.chipRealWords,
      remove: () => {
        rules.value.realWordsOnly = false
        rules.value.wordOrigin = 'any'
        triggerScan()
      },
    })
  } else if (activeOrigin === 'invented') {
    chips.push({
      id: 'invented-words',
      label: t.value.patterns.chipInventedWords,
      remove: () => {
        rules.value.wordOrigin = 'any'
        triggerScan()
      },
    })
  }
  if (r.soundFeel && r.soundFeel !== 'any') {
    const labelMap: Record<Exclude<SoundFeel, 'any'>, string> = {
      grounded: t.value.similarity.feelGrounded,
      crisp: t.value.similarity.feelCrisp,
      flowing: t.value.similarity.feelFlowing,
    }
    chips.push({
      id: `feel-${r.soundFeel}`,
      label: labelMap[r.soundFeel],
      remove: () => {
        rules.value.soundFeel = 'any'
        triggerScan()
      },
    })
  }
  if (r.definitionFilter === 'defined') {
    chips.push({
      id: 'def-defined',
      label: t.value.patterns.chipHasDefinition,
      remove: () => {
        rules.value.definitionFilter = 'any'
      },
    })
  } else if (r.definitionFilter === 'undefined') {
    chips.push({
      id: 'def-undefined',
      label: t.value.patterns.chipNoDefinition,
      remove: () => {
        rules.value.definitionFilter = 'any'
      },
    })
  }
  if (r.dnaMatch) {
    chips.push({
      id: 'dna-match',
      label: t.value.patterns.chipDna,
      remove: () => {
        rules.value.dnaMatch = false
        triggerScan()
      },
    })
  }
  return chips
})

const availabilitySegments = computed(() => [
  {
    value: 'all',
    label: t.value.filters.availabilityAll,
    count: results.value.length || undefined,
  },
  {
    value: 'available',
    label: t.value.filters.availabilityAvailable,
    count: results.value.length > 0 ? availableCount.value : undefined,
  },
  {
    value: 'taken',
    label: t.value.filters.availabilityTaken,
    count: results.value.length > 0 ? takenCount.value : undefined,
  },
])

const wordOriginOptions = computed<DropdownOption[]>(() => [
  {
    value: 'any',
    label: t.value.filters.wordOriginAny,
    icon: BookOpen,
    iconClass: 'text-[var(--ink-muted)]',
  },
  {
    value: 'dictionary',
    label: t.value.filters.wordOriginDictionary,
    icon: BookOpen,
    iconClass: 'text-[var(--accent-solar)]',
  },
  {
    value: 'invented',
    label: t.value.filters.wordOriginInvented,
    icon: Wand2,
    iconClass: 'text-[var(--accent-solar)]',
  },
])

const activeWordOrigin = computed<WordOrigin>(() => resolveWordOrigin(rules.value))

function onSelectWordOrigin(val: string): void {
  const next = (val === 'dictionary' || val === 'invented' ? val : 'any') as WordOrigin
  rules.value.wordOrigin = next
  rules.value.realWordsOnly = next === 'dictionary'
  void triggerScan(true)
}

const definitionFilterOptions = computed<DropdownOption[]>(() => [
  {
    value: 'any',
    label: t.value.filters.definitionFilterAny,
    icon: BookOpen,
    iconClass: 'text-[var(--ink-muted)]',
  },
  {
    value: 'defined',
    label: t.value.filters.definitionFilterDefined,
    icon: BookOpen,
    iconClass: 'text-[var(--accent-solar)]',
  },
  {
    value: 'undefined',
    label: t.value.filters.definitionFilterUndefined,
    icon: Wand2,
    iconClass: 'text-[var(--accent-solar)]',
  },
])

function onSelectDefinitionFilter(val: string): void {
  const next = (val === 'defined' || val === 'undefined' ? val : 'any') as DefinitionFilter
  rules.value.definitionFilter = next
  stoppedByUser = false
  if (next !== 'any') {
    if (results.value.length === 0) {
      void triggerScan(true)
    } else {
      scheduleDefinitionEnrich()
    }
  } else {
    defEnrichAbort?.abort()
    defEnrichAbort = null
    if (defEnrichTimer) {
      window.clearTimeout(defEnrichTimer)
      defEnrichTimer = null
    }
    isCheckingDefinitions.value = false
  }
}

async function runDefinitionEnrich(): Promise<void> {
  if (stoppedByUser || rules.value.definitionFilter === 'any') return
  const unchecked = results.value.filter(
    (r) => r.status !== 'checking' && r.hasDefinition === undefined,
  )
  if (unchecked.length === 0) return

  defEnrichAbort?.abort()
  const controller = new AbortController()
  defEnrichAbort = controller
  isCheckingDefinitions.value = true

  try {
    const stems = Array.from(new Set(unchecked.map((r) => r.stem)))
    const found = await batchCheckDefinitions(stems, selectedLanguages.value, controller.signal)
    if (controller.signal.aborted || stoppedByUser) return
    results.value = results.value.map((r) => {
      if (r.hasDefinition !== undefined) return r
      const hit = found.get(r.stem.toLowerCase())
      if (!hit) return r
      return {
        ...r,
        hasDefinition: hit.hasDefinition,
        definitionSummary: hit.summary,
      }
    })
  } finally {
    if (defEnrichAbort === controller) {
      isCheckingDefinitions.value = false
    }
  }
}

function scheduleDefinitionEnrich(): void {
  if (stoppedByUser || rules.value.definitionFilter === 'any') return
  if (defEnrichTimer) window.clearTimeout(defEnrichTimer)
  defEnrichTimer = window.setTimeout(() => {
    void runDefinitionEnrich()
  }, 180)
}

watch(
  () => [results.value.length, isScanning.value, rules.value.definitionFilter] as const,
  ([len, , defMode]) => {
    if (!stoppedByUser && defMode !== 'any' && len > 0) {
      scheduleDefinitionEnrich()
    }
  },
)

const sortOptions = computed<DropdownOption[]>(() => [
  { value: 'best', label: t.value.filters.sortBest },
  { value: 'shortest', label: t.value.filters.sortShortest },
  { value: 'price', label: t.value.filters.sortPrice },
])

const themeOptions = computed<DropdownOption[]>(() => [
  {
    value: 'auto',
    label: t.value.theme.auto,
    icon: Monitor,
    iconClass: 'text-[var(--ink-secondary)]',
  },
  {
    value: 'light',
    label: t.value.theme.light,
    icon: Sun,
    iconClass: 'text-[var(--accent-solar)]',
  },
  { value: 'dark', label: t.value.theme.dark, icon: Moon, iconClass: 'text-[var(--accent-sun)]' },
])

const LOCALE_FLAGS: Record<Locale, 'US' | 'NL' | 'JP'> = {
  'en-US': 'US',
  nl: 'NL',
  ja: 'JP',
}

const languageOptions: DropdownOption[] = LOCALES.map((l) => ({
  value: l.code,
  label: l.label,
  mobileLabel: l.short,
  meta: l.short,
  flag: LOCALE_FLAGS[l.code],
}))

const currencyOptions = computed<DropdownOption[]>(() => [
  {
    value: 'auto',
    label: fmt(t.value.currency.auto, { code: detectedCurrency.value }),
    mobileLabel: detectedCurrency.value,
    meta: detectedCurrency.value,
    flag: getCurrencyFlag(detectedCurrency.value),
    keywords:
      'auto automatic browser default ' +
      (supportedCurrencies.value.find((c) => c.code === detectedCurrency.value)?.countries ?? ''),
  },
  ...supportedCurrencies.value.map((c) => ({
    value: c.code,
    label: `${c.code} (${c.symbol})`,
    mobileLabel: c.code,
    meta: c.name,
    flag: c.flag,
    keywords: `${c.countries} ${c.symbol}`,
  })),
])

const hasAnyActiveFilters = computed(() => {
  const defaultTldKey = DEFAULT_TLDS.join(',')
  const currentTldKey = selectedTlds.value.join(',')
  return (
    currentTldKey !== defaultTldKey ||
    hasAnyRules(rules.value) ||
    selectedTones.value.length > 0 ||
    selectedLanguages.value.length > 0 ||
    similarityAxes.value.length > 0 ||
    availabilityFilter.value !== 'all' ||
    sortBy.value !== 'best'
  )
})

const quickExamples = ['euphoria', 'lumen.dev', 'kanso', 'velox.ai']

function saveShortlist(): void {
  void saveShortlistDb(shortlist.value)
}

function pushRecent(q: string): void {
  const clean = q.trim()
  if (!clean || clean.length > 48) return
  recentQueries.value = [clean, ...recentQueries.value.filter((x) => x !== clean)].slice(0, 5)
  void saveRecentDb(recentQueries.value)
}

function persistWorkspace(): void {
  if (!workspaceHydrated) return
  void saveWorkspaceState({
    query: query.value,
    selectedTlds: selectedTlds.value,
    rules: rules.value,
    vibe: vibe.value,
    selectedTones: selectedTones.value,
    selectedLanguages: selectedLanguages.value,
    similarityAxes: similarityAxes.value,
    similarityScope: similarityScope.value,
    availabilityFilter: availabilityFilter.value,
    sortBy: sortBy.value,
    themeMode: themeMode.value,
    locale: currentLocale.value,
    currencyMode: currencyMode.value,
  })
}

function confirmResetAllFilters(): void {
  resetConfirmOpen.value = false
  selectedTlds.value = [...DEFAULT_TLDS]
  rules.value = createEmptyRules()
  selectedTones.value = []
  selectedLanguages.value = []
  similarityAxes.value = []
  similarityScope.value = 'all'
  availabilityFilter.value = 'all'
  sortBy.value = 'best'
  persistWorkspace()
  if (query.value.trim()) {
    void triggerScan()
  } else {
    stopScan()
    hasSearched.value = false
    results.value = []
    lastTopPicks.value = []
  }
}

async function handleSavePreset(name: string, presetRules: PatternRules): Promise<void> {
  const preset: FilterPreset = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    createdAt: Date.now(),
    selectedTlds: [...selectedTlds.value],
    rules: presetRules,
    vibe: vibe.value,
    selectedTones: [...selectedTones.value],
    selectedLanguages: [...selectedLanguages.value],
    similarityAxes: [...similarityAxes.value],
    similarityScope: similarityScope.value,
  }
  await savePresetDb(preset)
  savedPresets.value = [preset, ...savedPresets.value]
}

function handleLoadPreset(preset: FilterPreset): void {
  selectedTlds.value = [...preset.selectedTlds]
  rules.value = {
    ...createEmptyRules(),
    ...preset.rules,
    contains: [...preset.rules.contains],
    excludes: [...preset.rules.excludes],
    positions: preset.rules.positions.map((p) => ({ ...p })),
  }
  selectedTones.value = preset.selectedTones
    ? [...preset.selectedTones]
    : preset.vibe !== 'any'
      ? [preset.vibe]
      : []
  selectedLanguages.value = preset.selectedLanguages ? [...preset.selectedLanguages] : []
  similarityAxes.value = preset.similarityAxes ? [...preset.similarityAxes] : []
  similarityScope.value = preset.similarityScope === 'selected' ? 'selected' : 'all'
  persistWorkspace()
  void triggerScan(true)
}

async function handleDeletePreset(id: string): Promise<void> {
  await deletePresetDb(id)
  savedPresets.value = savedPresets.value.filter((p) => p.id !== id)
}

function stopScan(): void {
  // Increment generation & flag user stop BEFORE aborting so zero late callbacks,
  // buffered batch flushes, or definition watchers can fire on or after this frame.
  scanGen++
  stoppedByUser = true
  if (debounceTimer) {
    window.clearTimeout(debounceTimer)
    debounceTimer = null
  }
  if (stopBtnTimer) {
    window.clearTimeout(stopBtnTimer)
    stopBtnTimer = null
  }
  if (defEnrichTimer) {
    window.clearTimeout(defEnrichTimer)
    defEnrichTimer = null
  }
  activeAbort?.abort()
  activeAbort = null
  defEnrichAbort?.abort()
  defEnrichAbort = null

  isScanning.value = false
  isScanningMore.value = false
  isCheckingDefinitions.value = false
  showStopButton.value = false

  // Immediately clear any still-spinning placeholder rows while preserving every
  // domain that already finished checking.
  if (results.value.some((r) => r.status === 'checking')) {
    results.value = results.value.flatMap((r) => {
      if (r.status !== 'checking') return [r]
      return r.isExact ? [{ ...r, status: 'unknown' as const }] : []
    })
  }
  updateWatcher?.notifyIdle()
}

async function triggerScan(allowEmpty = false): Promise<void> {
  const q = query.value.trim()
  const hasRules = hasAnyRules(rules.value)
  const hasToneOrLang = selectedTones.value.length > 0 || selectedLanguages.value.length > 0
  if (!allowEmpty && !q && !hasRules && !hasToneOrLang) {
    stopScan()
    hasSearched.value = false
    results.value = []
    lastTopPicks.value = []
    return
  }

  // Auto-include explicit TLD if typed directly in search (e.g. solis.nl)
  const explicitTld = extractExplicitTld(q)
  if (explicitTld && !selectedTlds.value.includes(explicitTld)) {
    selectedTlds.value = [explicitTld, ...selectedTlds.value]
  }

  stoppedByUser = false
  activeAbort?.abort()
  defEnrichAbort?.abort()
  defEnrichAbort = null
  if (defEnrichTimer) {
    window.clearTimeout(defEnrichTimer)
    defEnrichTimer = null
  }
  isCheckingDefinitions.value = false

  const controller = new AbortController()
  activeAbort = controller
  const myGen = ++scanGen

  scanWave.value = 0
  isScanning.value = true
  isScanningMore.value = false
  hasSearched.value = true
  if (stopBtnTimer) window.clearTimeout(stopBtnTimer)
  stopBtnTimer = window.setTimeout(() => {
    if (isScanning.value && myGen === scanGen) showStopButton.value = true
  }, 180)
  if (q) pushRecent(q)

  try {
    await runDomainScan(
      {
        query: q,
        tlds: selectedTlds.value,
        vibe: vibe.value,
        tones: selectedTones.value,
        languages: selectedLanguages.value,
        similarityAxes: similarityAxes.value,
        similarityScope: similarityScope.value,
        rules: rules.value,
        wave: 0,
      },
      controller.signal,
      {
        onInit(placeholders) {
          if (myGen !== scanGen) return
          // Preserve already-verified statuses from existing rows so rapid typing never flashes
          const prevByDomain = new Map(results.value.map((r) => [r.domain, r]))
          results.value = placeholders.map((p) => {
            if (p.status !== 'checking') return p
            const prev = prevByDomain.get(p.domain)
            if (prev && prev.status !== 'checking') {
              return {
                ...p,
                status: prev.status,
                source: prev.source,
                confidence: prev.confidence,
                registrar: prev.registrar,
                createdAt: prev.createdAt,
                expiresAt: prev.expiresAt,
                nameservers: prev.nameservers,
                dnsRecords: prev.dnsRecords,
                latencyMs: prev.latencyMs,
              }
            }
            return p
          })
        },
        onAppend(more) {
          if (myGen !== scanGen) return
          const existing = new Set(results.value.map((r) => r.domain))
          const fresh = more.filter((m) => !existing.has(m.domain))
          if (fresh.length > 0) {
            results.value = [...results.value, ...fresh]
          }
          scanWave.value++
        },
        onUpdate(updated) {
          if (myGen !== scanGen) return
          const idx = results.value.findIndex((r) => r.domain === updated.domain)
          if (idx !== -1) {
            results.value[idx] = updated
          } else {
            results.value.push(updated)
          }
          if (inspectedDomain.value?.domain === updated.domain) {
            inspectedDomain.value = updated
          }
        },
        onBatchUpdate(batch) {
          if (myGen !== scanGen || batch.length === 0) return
          const next = results.value.slice()
          const idxMap = new Map(next.map((r, i) => [r.domain, i]))
          for (const updated of batch) {
            const idx = idxMap.get(updated.domain)
            if (idx !== undefined) {
              next[idx] = updated
            } else {
              idxMap.set(updated.domain, next.length)
              next.push(updated)
            }
            if (inspectedDomain.value?.domain === updated.domain) {
              inspectedDomain.value = updated
            }
          }
          results.value = next
        },
        onComplete() {
          if (myGen !== scanGen) return
          // Safety net: ensure no row is ever left stuck in 'checking' once a scan finishes
          results.value = results.value.map((r) =>
            r.status === 'checking' ? { ...r, status: 'unknown' } : r,
          )
          isScanning.value = false
          isScanningMore.value = false
          showStopButton.value = false
          if (stopBtnTimer) {
            window.clearTimeout(stopBtnTimer)
            stopBtnTimer = null
          }
          updateWatcher?.notifyIdle()
        },
      },
    )
  } finally {
    if (myGen === scanGen) {
      isScanning.value = false
      isScanningMore.value = false
      showStopButton.value = false
    }
  }
}

async function scanMoreIdeas(sweepAll = false): Promise<void> {
  if (isScanning.value) return
  stoppedByUser = false
  activeAbort?.abort()
  const controller = new AbortController()
  activeAbort = controller
  const myGen = ++scanGen

  scanWave.value += 1
  isScanning.value = true
  isScanningMore.value = true
  if (stopBtnTimer) {
    window.clearTimeout(stopBtnTimer)
    stopBtnTimer = null
  }
  if (sweepAll) {
    showStopButton.value = true
  } else {
    stopBtnTimer = window.setTimeout(() => {
      if (isScanning.value && myGen === scanGen) showStopButton.value = true
    }, 180)
  }
  const existingStems = new Set(results.value.map((r) => r.stem))

  try {
    await runDomainScan(
      {
        query: query.value.trim(),
        tlds: selectedTlds.value,
        vibe: vibe.value,
        tones: selectedTones.value,
        languages: selectedLanguages.value,
        similarityAxes: similarityAxes.value,
        similarityScope: similarityScope.value,
        rules: rules.value,
        limit: sweepAll ? 240 : 100,
        sweepAll,
        wave: scanWave.value,
        excludeStems: existingStems,
      },
      controller.signal,
      {
        onInit() {
          /* Appending only */
        },
        onAppend(more) {
          if (myGen !== scanGen) return
          const existing = new Set(results.value.map((r) => r.domain))
          const fresh = more.filter((m) => !existing.has(m.domain))
          if (fresh.length > 0) {
            results.value = [...results.value, ...fresh]
          }
        },
        onUpdate(updated) {
          if (myGen !== scanGen) return
          const idx = results.value.findIndex((r) => r.domain === updated.domain)
          if (idx !== -1) {
            results.value[idx] = updated
          } else {
            results.value.push(updated)
          }
        },
        onBatchUpdate(batch) {
          if (myGen !== scanGen || batch.length === 0) return
          const next = results.value.slice()
          const idxMap = new Map(next.map((r, i) => [r.domain, i]))
          for (const updated of batch) {
            const idx = idxMap.get(updated.domain)
            if (idx !== undefined) {
              next[idx] = updated
            } else {
              idxMap.set(updated.domain, next.length)
              next.push(updated)
            }
          }
          results.value = next
        },
        onComplete() {
          if (myGen !== scanGen) return
          results.value = results.value.map((r) =>
            r.status === 'checking' ? { ...r, status: 'unknown' } : r,
          )
          isScanning.value = false
          isScanningMore.value = false
          showStopButton.value = false
          if (stopBtnTimer) {
            window.clearTimeout(stopBtnTimer)
            stopBtnTimer = null
          }
          updateWatcher?.notifyIdle()
        },
      },
    )
  } finally {
    if (myGen === scanGen) {
      isScanning.value = false
      isScanningMore.value = false
      showStopButton.value = false
      if (stopBtnTimer) {
        window.clearTimeout(stopBtnTimer)
        stopBtnTimer = null
      }
    }
  }
}

function scheduleLiveScan(): void {
  if (debounceTimer) window.clearTimeout(debounceTimer)
  debounceTimer = window.setTimeout(() => {
    void triggerScan()
  }, 320)
}

function onSubmitSearch(): void {
  if (debounceTimer) window.clearTimeout(debounceTimer)
  void triggerScan(true)
}

function clearSearch(): void {
  query.value = ''
  if (
    !hasAnyRules(rules.value) &&
    selectedTones.value.length === 0 &&
    selectedLanguages.value.length === 0
  ) {
    stopScan()
    hasSearched.value = false
    results.value = []
  } else {
    void triggerScan()
  }
  searchInputRef.value?.focus()
}

function applyExample(example: string): void {
  query.value = example
  void triggerScan()
}

function toggleSingleWords(): void {
  rules.value.singleWordOnly = !rules.value.singleWordOnly
  void triggerScan()
}

function onApplyPatternRules(nextRules: PatternRules): void {
  rules.value = nextRules
  void triggerScan()
}

function onUpdateTlds(next: string[]): void {
  selectedTlds.value = next
  void triggerScan(true)
}

function onUpdateTones(next: StyleTone[]): void {
  selectedTones.value = next
  void triggerScan(true)
}

function onUpdateLanguages(next: string[]): void {
  selectedLanguages.value = next
  // If user picks specific languages while Similarity is active, switch scope to selected automatically
  if (next.length > 0 && similarityAxes.value.length > 0) {
    similarityScope.value = 'selected'
  }
  void triggerScan(true)
}

function onUpdateSimilarityAxes(next: SimilarityAxis[]): void {
  similarityAxes.value = next
  if (query.value.trim()) {
    void triggerScan()
  }
}

function onUpdateSimilarityScope(next: SimilarityLangScope): void {
  similarityScope.value = next
  if (query.value.trim() && similarityAxes.value.length > 0) {
    void triggerScan()
  }
}

function onUpdateSoundFeel(next: SoundFeel): void {
  rules.value.soundFeel = next
  void triggerScan(true)
}

function toggleSave(item: DomainResult): void {
  const exists = shortlist.value.some((s) => s.domain === item.domain)
  if (exists) {
    shortlist.value = shortlist.value.filter((s) => s.domain !== item.domain)
  } else {
    shortlist.value = [item, ...shortlist.value]
  }
  saveShortlist()
}

function removeShortlist(domain: string): void {
  shortlist.value = shortlist.value.filter((s) => s.domain !== domain)
  saveShortlist()
}

function updateShortlistNote(domain: string, note: string): void {
  shortlist.value = shortlist.value.map((s) => (s.domain === domain ? { ...s, note } : s))
  saveShortlist()
}

function onInspectorUpdated(updated: DomainResult): void {
  inspectedDomain.value = updated
  const idx = results.value.findIndex((r) => r.domain === updated.domain)
  if (idx !== -1) results.value[idx] = updated
  const sIdx = shortlist.value.findIndex((s) => s.domain === updated.domain)
  if (sIdx !== -1) {
    shortlist.value[sIdx] = { ...updated, note: shortlist.value[sIdx].note }
    saveShortlist()
  }
}

async function copyShareSearchLink(): Promise<void> {
  const url = buildShareUrl(
    {
      query: query.value,
      tlds: selectedTlds.value,
      vibe: vibe.value,
      tones: selectedTones.value,
      languages: selectedLanguages.value,
      similarityAxes: similarityAxes.value,
      similarityScope: similarityScope.value,
      rules: rules.value,
    },
    location.href,
  )
  try {
    await navigator.clipboard.writeText(url)
    shareCopied.value = true
    window.setTimeout(() => {
      shareCopied.value = false
    }, 1800)
  } catch {
    /* Clipboard unavailable. */
  }
}

function exportResultsCsv(): void {
  const rows = filteredResults.value
  if (rows.length === 0) return
  const header = 'domain,status,source,score,wholesale_usd'
  const body = rows.map(
    (r) =>
      `${r.domain},${r.status},${r.source ?? ''},${r.score},${Number.isFinite(r.wholesaleUsd) ? r.wholesaleUsd.toFixed(2) : ''}`,
  )
  const blob = new Blob([[header, ...body].join('\n') + '\n'], {
    type: 'text/csv;charset=utf-8',
  })
  const href = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = href
  a.download = `solaris-domains-${rows.length}.csv`
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(href), 1000)
}

async function triggerPwaInstall(): Promise<void> {
  if (!installPrompt.value) return
  try {
    await installPrompt.value.prompt()
    await installPrompt.value.userChoice
  } finally {
    installPrompt.value = null
  }
}

function onBeforeInstallPrompt(e: Event): void {
  e.preventDefault()
  installPrompt.value = e as InstallPromptEvent
}

const anyOverlayOpen = computed(
  () =>
    extensionsOpen.value ||
    patternOpen.value ||
    shortlistOpen.value ||
    shortcutsOpen.value ||
    installGuideOpen.value ||
    resetConfirmOpen.value ||
    Boolean(inspectedDomain.value),
)

function focusSearchFromDock(): void {
  window.scrollTo({ top: 0, behavior: 'smooth' })
  window.setTimeout(() => searchInputRef.value?.focus(), 140)
}

function clearShortlist(): void {
  shortlist.value = []
  saveShortlist()
}

function restoreShortlist(items: DomainResult[]): void {
  shortlist.value = items
  saveShortlist()
}

function exploreSimilarFromInspector(stem: string): void {
  inspectedDomain.value = null
  query.value = stem
  if (similarityAxes.value.length === 0) {
    similarityAxes.value = ['look', 'sound', 'meaning']
  }
  void triggerScan()
}

// Motion focus & scan ribbon animations
watch(searchFocused, (focused) => {
  if (!searchBoxRef.value) return
  springTo(
    searchBoxRef.value,
    {
      scale: focused ? 1.006 : 1,
      boxShadow: focused
        ? '0 0 0 3px var(--accent-glow), 0 14px 36px -12px rgb(239 111 38 / 0.22)'
        : '0 2px 10px -4px rgb(0 0 0 / 0.06)',
    },
    MOTION.snappy,
  )
})

watch(isScanning, (scanning) => {
  if (!scanRibbonRef.value) return
  springTo(
    scanRibbonRef.value,
    { scaleY: scanning ? 1 : 0, opacity: scanning ? 1 : 0 },
    MOTION.snappy,
  )
})

function onScroll(): void {
  scrolled.value = window.scrollY > 12
}

function onGlobalKeydown(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    searchInputRef.value?.focus()
    searchInputRef.value?.select()
    return
  }
  const tag = document.activeElement?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
  if (e.metaKey || e.ctrlKey || e.altKey) return

  if (e.key === '/') {
    e.preventDefault()
    searchInputRef.value?.focus()
  } else if (e.key === '?') {
    e.preventDefault()
    shortcutsOpen.value = !shortcutsOpen.value
  } else if (e.key.toLowerCase() === 'p') {
    e.preventDefault()
    patternOpen.value = true
  } else if (e.key.toLowerCase() === 'e') {
    e.preventDefault()
    extensionsOpen.value = true
  } else if (e.key.toLowerCase() === 's') {
    e.preventDefault()
    shortlistOpen.value = true
  }
}

watch(
  [
    query,
    selectedTlds,
    rules,
    selectedTones,
    selectedLanguages,
    similarityAxes,
    similarityScope,
    availabilityFilter,
    sortBy,
    themeMode,
    currentLocale,
    currencyMode,
  ],
  () => {
    persistWorkspace()
  },
  { deep: true },
)

onMounted(async () => {
  activeLegalPage.value = readLegalPageFromUrl()
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('keydown', onGlobalKeydown)
  window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
  window.addEventListener('popstate', onPopState)
  updateWatcher = watchBuildUpdates(() => isScanning.value)
  void refreshExchangeRates()

  // Hydrate persistent browser IndexedDB state (including theme, language, currency & all filters)
  const [ws, sl, rec, presets] = await Promise.all([
    loadWorkspaceState(),
    loadShortlistDb(),
    loadRecentDb(),
    listPresetsDb(),
  ])
  shortlist.value = sl
  recentQueries.value = rec
  savedPresets.value = presets
  if (ws) {
    selectedTlds.value = ws.selectedTlds
    rules.value = {
      ...createEmptyRules(),
      ...ws.rules,
      contains: [...(ws.rules.contains ?? [])],
      excludes: [...(ws.rules.excludes ?? [])],
      positions: (ws.rules.positions ?? []).map((p) => ({ ...p })),
    }
    selectedTones.value = ws.selectedTones ?? (ws.vibe !== 'any' ? [ws.vibe] : [])
    selectedLanguages.value = ws.selectedLanguages ?? []
    similarityAxes.value = ws.similarityAxes ?? []
    similarityScope.value = ws.similarityScope ?? 'all'
    availabilityFilter.value = ws.availabilityFilter
    sortBy.value = ws.sortBy
    query.value = ws.query
    if (ws.themeMode) setTheme(ws.themeMode)
    if (ws.locale) setLocale(ws.locale)
    if (ws.currencyMode) setCurrency(ws.currencyMode as CurrencyMode)
  }

  // URL deep link overrides saved workspace cleanly when opening a shared search URL
  const fromUrl = parseShareUrl(location.href)
  if (fromUrl) {
    if (typeof fromUrl.query === 'string') query.value = fromUrl.query
    if (fromUrl.tlds && fromUrl.tlds.length > 0) selectedTlds.value = fromUrl.tlds
    if (fromUrl.tones) selectedTones.value = fromUrl.tones
    else if (fromUrl.vibe && fromUrl.vibe !== 'any') selectedTones.value = [fromUrl.vibe]
    if (fromUrl.languages) selectedLanguages.value = fromUrl.languages
    if (fromUrl.similarityAxes) similarityAxes.value = fromUrl.similarityAxes
    if (fromUrl.similarityScope) similarityScope.value = fromUrl.similarityScope
    if (fromUrl.rules) rules.value = fromUrl.rules
  }

  workspaceHydrated = true
  if (
    fromUrl ||
    query.value.trim() ||
    hasAnyRules(rules.value) ||
    selectedTones.value.length > 0 ||
    selectedLanguages.value.length > 0
  ) {
    void triggerScan(Boolean(fromUrl))
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('keydown', onGlobalKeydown)
  window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
  window.removeEventListener('popstate', onPopState)
  if (debounceTimer) window.clearTimeout(debounceTimer)
  if (defEnrichTimer) window.clearTimeout(defEnrichTimer)
  defEnrichAbort?.abort()
  stopScan()
  updateWatcher?.stop()
})
</script>

<template>
  <LegalPage
    v-if="activeLegalPage"
    :page="activeLegalPage"
    @back="closeLegalPage"
    @switch-page="openLegalPage"
  />
  <div v-else class="app-shell min-h-dvh flex flex-col relative overflow-x-clip">
    <!-- Sticky Header -->
    <header
      class="sticky top-0 z-30 transition-all duration-200 pt-[var(--safe-top)]"
      :class="scrolled ? 'liquid-glass-header' : 'bg-transparent border-b border-transparent'"
    >
      <div
        class="max-w-[1160px] mx-auto h-13 sm:h-15 pl-[max(12px,var(--safe-left))] pr-[max(12px,var(--safe-right))] sm:px-6 flex items-center justify-between gap-3 lg:gap-6 max-[359px]:gap-1.5"
      >
        <!-- Brand Mark & Wordmark (never squished on narrow mobile viewports) -->
        <button
          type="button"
          class="flex items-center gap-1.5 sm:gap-2.5 shrink-0 cursor-pointer group"
          @click="clearSearch"
        >
          <BrandMark class="w-7 h-7 sm:w-9 sm:h-9 max-[359px]:w-6.5 max-[359px]:h-6.5" />
          <div class="flex items-baseline gap-2.5">
            <span
              class="text-[17px] sm:text-[22px] font-extrabold tracking-tight text-[var(--ink-primary)] max-[359px]:text-[16px]"
            >
              {{ t.app.name }}
            </span>
            <span
              class="text-sm font-medium text-[var(--ink-muted)] whitespace-nowrap"
              :class="installPrompt ? 'hidden xl:inline' : 'hidden lg:inline'"
            >
              {{ t.app.tagline }}
            </span>
          </div>
        </button>

        <!-- Right Controls: Currency, Language, Theme, Shortlist -->
        <div class="flex items-center gap-1.5 md:gap-2 shrink-0 max-[359px]:gap-1">
          <!-- Native PWA Install button (shown only when browser offers installability) -->
          <button
            v-if="installPrompt"
            type="button"
            class="hidden lg:inline-flex h-9.5 px-3 rounded-full border border-[var(--accent-solar)]/40 bg-[var(--accent-solar)]/10 hover:bg-[var(--accent-solar)]/16 text-[13px] font-semibold text-[var(--accent-solar)] items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            @click="triggerPwaInstall"
          >
            <Download class="w-3.5 h-3.5 shrink-0" />
            <span>{{ t.extras.installApp }}</span>
          </button>

          <DropdownMenu
            :model-value="currencyMode"
            :options="currencyOptions"
            :label="t.currency.label"
            align="right"
            compact
            hide-chevron-on-mobile
            searchable
            :search-placeholder="t.currency.searchPlaceholder"
            @update:model-value="(val) => setCurrency(val as CurrencyMode)"
          >
            <template #icon>
              <Coins class="w-3.5 h-3.5 text-[var(--ink-muted)]" />
            </template>
          </DropdownMenu>

          <DropdownMenu
            :model-value="currentLocale"
            :options="languageOptions"
            :label="t.language.label"
            align="right"
            compact
            hide-chevron-on-mobile
            @update:model-value="(val) => setLocale(val as Locale)"
          >
            <template #icon>
              <Languages class="w-3.5 h-3.5 text-[var(--ink-muted)]" />
            </template>
          </DropdownMenu>

          <DropdownMenu
            :model-value="themeMode"
            :options="themeOptions"
            :label="t.theme.label"
            align="right"
            compact
            hide-label-on-mobile
            @update:model-value="(val) => setTheme(val as ThemeMode)"
          >
            <template #icon>
              <Monitor v-if="themeMode === 'auto'" class="w-4 h-4 text-[var(--ink-secondary)]" />
              <Sun
                v-else-if="resolvedTheme === 'light'"
                class="w-4 h-4 text-[var(--accent-solar)]"
              />
              <Moon v-else class="w-4 h-4 text-[var(--accent-sun)]" />
            </template>
          </DropdownMenu>

          <button
            type="button"
            class="relative h-9 md:h-9.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] font-semibold text-[var(--ink-primary)] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap max-[359px]:h-8.5"
            :class="
              shortlist.length > 0
                ? 'px-2.5 md:px-2.5 lg:px-3 max-[359px]:px-2'
                : 'w-9 md:w-auto md:px-2.5 lg:px-3 max-[359px]:w-8.5'
            "
            :aria-label="t.shortlist.title"
            @click="shortlistOpen = true"
          >
            <Heart
              class="w-4 h-4 md:w-3.5 md:h-3.5 transition-colors shrink-0"
              :class="
                shortlist.length > 0
                  ? 'fill-[#EF4444] text-[#EF4444]'
                  : 'text-[var(--ink-secondary)]'
              "
            />
            <span class="hidden md:inline">{{ t.shortlist.title }}</span>
            <span
              v-if="shortlist.length > 0"
              class="font-mono text-[11px] font-semibold tabular-nums text-[#EF4444]"
            >
              {{ shortlist.length }}
            </span>
          </button>
        </div>
      </div>
    </header>

    <!-- PWA Update Notification Pill (when a new build is detected mid-scan) -->
    <div
      v-if="updateAvailable"
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 liquid-glass rounded-full pl-4 pr-2 py-1.5 flex items-center gap-3"
    >
      <span class="text-xs font-medium text-[var(--ink-primary)]">{{ t.app.updateReady }}</span>
      <button
        type="button"
        class="h-8 px-3 rounded-full bg-[var(--accent-solar)] text-[var(--ink-on-accent)] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
        @click="updateWatcher?.applyNow()"
      >
        <RefreshCw class="w-3 h-3" />
        {{ t.app.updateAction }}
      </button>
    </div>

    <!-- Main Column -->
    <main
      class="flex-1 relative max-w-[960px] w-full mx-auto pl-[max(16px,var(--safe-left))] pr-[max(16px,var(--safe-right))] sm:px-6 pb-[calc(44px+var(--safe-bottom))]"
    >
      <!-- Animated Halftone Sun Hero Canvas -->
      <HalftoneSun :scanning="isScanning" :focused="searchFocused" :compact="hasSearched" />

      <!-- Hero Copy (smooth grid-row morph when results appear) -->
      <section
        class="relative transition-[padding] duration-300 ease-out"
        :class="hasSearched ? 'pt-3 sm:pt-6 pb-4' : 'pt-6 sm:pt-18 pb-6 sm:pb-8'"
      >
        <div class="hero-collapse mb-7 sm:mb-9" :data-collapsed="hasSearched">
          <div>
            <div class="text-center max-w-[650px] mx-auto space-y-3">
              <h1
                class="text-3xl sm:text-5xl font-extrabold tracking-[-0.035em] leading-[1.08] text-[var(--ink-primary)]"
              >
                {{ t.app.heroTitle }}
              </h1>
              <p class="text-sm sm:text-base text-[var(--ink-secondary)] leading-relaxed">
                {{ t.app.heroSubtitle }}
              </p>
            </div>
          </div>
        </div>

        <!-- Hero Search Studio Bar -->
        <form
          ref="searchBoxRef"
          class="relative h-[58px] sm:h-[64px] rounded-[22px] bg-[var(--bg-elevated)] border border-[var(--border-strong)] flex items-center gap-2 pl-4 pr-2 overflow-hidden transition-colors"
          :class="searchFocused ? 'border-[var(--border-focus)]' : ''"
          @submit.prevent="onSubmitSearch"
        >
          <Search
            class="w-5 h-5 shrink-0 transition-colors duration-200"
            :class="searchFocused ? 'text-[var(--accent-solar)]' : 'text-[var(--ink-muted)]'"
          />

          <input
            ref="searchInputRef"
            v-model="query"
            type="text"
            autocapitalize="off"
            autocomplete="off"
            spellcheck="false"
            :placeholder="t.search.placeholder"
            class="flex-1 min-w-0 h-full bg-transparent text-base sm:text-lg font-semibold tracking-[-0.01em] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] placeholder:font-normal focus:outline-none"
            @focus="searchFocused = true"
            @blur="searchFocused = false"
            @input="scheduleLiveScan"
          />

          <button
            v-if="query"
            type="button"
            class="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:text-[var(--ink-primary)] hover:bg-[var(--bg-hover)] transition-colors cursor-pointer shrink-0"
            :aria-label="t.search.clear"
            @click="clearSearch"
          >
            <X class="w-4 h-4" />
          </button>

          <MotionStateButton
            :active="isStoppable"
            button-class="h-11 min-w-[92px] px-4 rounded-[14px] text-sm font-semibold inline-flex items-center justify-center transition-[background-color,color,border-color,opacity] duration-200 cursor-pointer shrink-0 border"
            :class="
              isStoppable
                ? 'bg-[var(--bg-muted)] border-[var(--border-strong)] text-[var(--ink-primary)] hover:bg-[var(--bg-hover)]'
                : 'bg-[var(--accent-solar)] border-transparent text-[var(--ink-on-accent)] hover:opacity-92'
            "
            @click="isStoppable ? stopScan() : onSubmitSearch()"
          >
            <template #idle>
              <span>{{ t.search.button }}</span>
            </template>
            <template #active>
              <Square class="w-3.5 h-3.5 fill-current text-[var(--accent-solar)] shrink-0" />
              <span>{{ t.search.stop }}</span>
            </template>
          </MotionStateButton>

          <!-- Embedded Animated Halftone Scan Ribbon -->
          <div
            ref="scanRibbonRef"
            aria-hidden="true"
            class="pointer-events-none absolute inset-x-0 bottom-0 h-[3.5px] halftone-scan-ribbon origin-bottom opacity-0 scale-y-0"
          />
        </form>

        <!-- Responsive Filter Bar: clean 2-col balanced grid on mobile -> single row on tablet/desktop -->
        <div class="mt-3.5 grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 py-1">
          <!-- Extensions Trigger -->
          <button
            type="button"
            class="h-[42px] w-full sm:w-auto justify-center px-3.5 sm:px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-sm font-medium text-[var(--ink-primary)] inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer"
            @click="extensionsOpen = true"
          >
            <Globe class="w-4 h-4 text-[var(--accent-solar)] shrink-0" />
            <span class="font-mono font-semibold text-[13px] truncate">{{ tldSummaryLabel }}</span>
          </button>

          <!-- Pattern & Letters Builder Trigger -->
          <button
            type="button"
            class="h-[42px] w-full sm:w-auto justify-center px-3.5 sm:px-4 rounded-full border text-sm font-medium inline-flex items-center gap-2 shrink-0 transition-colors cursor-pointer"
            :class="
              activePatternCount > 0
                ? 'bg-[var(--accent-solar)]/12 border-[var(--accent-solar)]/50 text-[var(--ink-primary)] font-semibold'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--ink-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)]'
            "
            @click="patternOpen = true"
          >
            <SlidersHorizontal class="w-4 h-4 text-[var(--accent-solar)] shrink-0" />
            <span class="truncate">{{ t.filters.pattern }}</span>
            <span
              v-if="activePatternCount > 0"
              class="min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--accent-solar)] text-[var(--ink-on-accent)] font-mono text-xs font-bold inline-flex items-center justify-center tabular-nums shrink-0"
            >
              {{ activePatternCount }}
            </span>
          </button>

          <!-- Single Words Only Instant Toggle -->
          <button
            type="button"
            role="switch"
            :aria-checked="rules.singleWordOnly"
            :title="t.filters.singleWordsHint"
            class="h-[42px] w-full sm:w-auto justify-center px-3.5 sm:px-4 rounded-full border text-sm font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
            :class="
              rules.singleWordOnly
                ? 'bg-[var(--accent-solar)]/12 border-[var(--accent-solar)]/55 text-[var(--ink-primary)] font-semibold'
                : 'bg-[var(--bg-elevated)] border-[var(--border-subtle)] text-[var(--ink-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--ink-primary)]'
            "
            @click="toggleSingleWords"
          >
            <Type
              class="w-4 h-4 shrink-0"
              :class="
                rules.singleWordOnly ? 'text-[var(--accent-solar)]' : 'text-[var(--ink-muted)]'
              "
            />
            <span class="truncate">{{ t.filters.singleWords }}</span>
          </button>

          <!-- Word Origin Filter (All / Dictionary / Invented) -->
          <DropdownMenu
            :model-value="activeWordOrigin"
            :options="wordOriginOptions"
            :label="t.filters.wordOriginLabel"
            align="left"
            full-width-mobile
            @update:model-value="onSelectWordOrigin"
          >
            <template #icon>
              <Wand2
                v-if="activeWordOrigin === 'invented'"
                class="w-4 h-4 text-[var(--accent-solar)] shrink-0"
              />
              <BookOpen
                v-else
                class="w-4 h-4 shrink-0"
                :class="
                  activeWordOrigin === 'dictionary'
                    ? 'text-[var(--accent-solar)]'
                    : 'text-[var(--ink-muted)]'
                "
              />
            </template>
          </DropdownMenu>

          <!-- Definition Presence Filter (Any / Has definition / No definition) -->
          <DropdownMenu
            :model-value="rules.definitionFilter"
            :options="definitionFilterOptions"
            :label="t.filters.definitionFilterLabel"
            align="left"
            full-width-mobile
            @update:model-value="onSelectDefinitionFilter"
          >
            <template #icon>
              <Wand2
                v-if="rules.definitionFilter === 'undefined'"
                class="w-4 h-4 text-[var(--accent-solar)] shrink-0"
              />
              <BookOpen
                v-else
                class="w-4 h-4 shrink-0"
                :class="
                  rules.definitionFilter === 'defined'
                    ? 'text-[var(--accent-solar)]'
                    : 'text-[var(--ink-muted)]'
                "
              />
            </template>
          </DropdownMenu>

          <!-- Multi-Select Look / Sound / Meaning Similarity Selector -->
          <SimilarityMenu
            :axes="similarityAxes"
            :scope="similarityScope"
            :sound-feel="rules.soundFeel"
            :selected-languages="selectedLanguages"
            :has-query="Boolean(query.trim())"
            full-width-mobile
            @update:axes="onUpdateSimilarityAxes"
            @update:scope="onUpdateSimilarityScope"
            @update:sound-feel="onUpdateSoundFeel"
          />

          <!-- Multi-Select Tone & World Languages Selector (full-width row on mobile for grid symmetry) -->
          <div class="col-span-2 sm:col-span-1 sm:w-auto">
            <ToneLanguageMenu
              :tones="selectedTones"
              :languages="selectedLanguages"
              full-width-mobile
              @update:tones="onUpdateTones"
              @update:languages="onUpdateLanguages"
            />
          </div>

          <!-- Availability Physics Segmented Control (full-width row on mobile, inline on sm+) -->
          <div class="col-span-2 sm:col-span-1 sm:w-auto">
            <SegmentedControl v-model="availabilityFilter" :items="availabilitySegments" />
          </div>

          <!-- Reset Active Filters Trigger (with Confirmation Modal) -->
          <button
            v-if="hasAnyActiveFilters"
            type="button"
            class="col-span-2 sm:col-span-1 h-[42px] w-full sm:w-auto justify-center px-3.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--status-taken-border)] hover:text-[var(--status-taken-ink)] text-sm font-medium text-[var(--ink-secondary)] inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
            @click="resetConfirmOpen = true"
          >
            <RotateCcw class="w-3.5 h-3.5" />
            <span>{{ t.resetConfirm.button }}</span>
          </button>
        </div>

        <!-- Active Pattern Chips Row (Conditional) -->
        <div v-if="activeRuleChips.length > 0" class="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button
            v-for="chip in activeRuleChips"
            :key="chip.id"
            type="button"
            class="h-8 px-3 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-strong)] text-xs font-mono text-[var(--ink-primary)] inline-flex items-center gap-1.5 hover:border-[var(--accent-solar)] transition-colors cursor-pointer"
            @click="chip.remove()"
          >
            <span>{{ chip.label }}</span>
            <X class="w-3 h-3 text-[var(--ink-muted)]" />
          </button>
          <button
            type="button"
            class="h-8 px-2.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--accent-solar)] transition-colors cursor-pointer"
            @click="resetConfirmOpen = true"
          >
            {{ t.filters.clearAll }}
          </button>
        </div>

        <!-- Quick Examples & Recent Searches (Empty State only) -->
        <div
          v-if="!hasSearched"
          class="mt-5 flex flex-wrap items-center justify-center gap-2 text-sm text-[var(--ink-muted)]"
        >
          <span>{{ t.search.tryExamples }}</span>
          <button
            v-for="ex in quickExamples"
            :key="ex"
            type="button"
            class="h-9 px-3.5 rounded-full bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/50 font-mono text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
            @click="applyExample(ex)"
          >
            {{ ex }}
          </button>
          <template v-if="recentQueries.length > 0">
            <span class="mx-1 text-[var(--border-strong)]">|</span>
            <span>{{ t.search.recentTitle }}:</span>
            <button
              v-for="rec in recentQueries.slice(0, 3)"
              :key="rec"
              type="button"
              class="h-9 max-w-[160px] truncate px-3.5 rounded-full bg-[var(--bg-muted)] hover:bg-[var(--bg-hover)] font-mono text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
              @click="applyExample(rec)"
            >
              {{ rec }}
            </button>
          </template>
        </div>
      </section>

      <!-- Live Results Stage -->
      <div v-if="hasSearched" class="relative space-y-6">
        <!-- Zone 1: Exact Match Spotlight -->
        <ExactMatchCard
          v-if="exactResult"
          :result="exactResult"
          :similar-available="similarAvailable"
          :saved-domains="savedSet"
          @toggle-save="toggleSave"
          @inspect="(item) => (inspectedDomain = item)"
        />

        <!-- Zone 2: Top Ranked Available Picks -->
        <TopPicksStrip
          v-if="topPicks.length > 0"
          :picks="topPicks"
          :saved-domains="savedSet"
          @toggle-save="toggleSave"
          @inspect="(item) => (inspectedDomain = item)"
        />

        <!-- Zone 3: Full Single-Column Registrar-Grade Results List -->
        <section class="space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p
                class="font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--accent-solar)]"
              >
                {{ t.results.allResultsEyebrow }}
              </p>
              <p class="text-xs font-medium text-[var(--ink-secondary)] tabular-nums mt-0.5">
                <template v-if="isScanning">
                  {{ fmt(t.search.scanningProgress, { done: doneCount, total: results.length }) }}
                </template>
                <template v-else-if="isCheckingDefinitions">
                  {{ t.filters.checkingDefinitions }} ·
                  {{ fmt(t.results.availableCount, { avail: availableCount, checked: doneCount }) }}
                </template>
                <template v-else>
                  {{ fmt(t.results.availableCount, { avail: availableCount, checked: doneCount }) }}
                </template>
              </p>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button
                v-if="filteredResults.length > 0"
                type="button"
                class="h-9 md:h-9.5 px-3 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[13px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                @click="exportResultsCsv"
              >
                <Download class="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                <span>{{ t.extras.exportCsv }}</span>
              </button>

              <MotionStateButton
                :active="shareCopied"
                button-class="h-9 md:h-9.5 px-3 rounded-full border text-[13px] font-medium inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                :class="
                  shareCopied
                    ? 'border-[var(--status-avail-border)] bg-[var(--status-avail-bg)] text-[var(--status-avail-ink)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
                "
                @click="copyShareSearchLink"
              >
                <template #idle>
                  <Share2 class="w-3.5 h-3.5 text-[var(--ink-muted)] shrink-0" />
                  <span>{{ t.extras.shareLink }}</span>
                </template>
                <template #active>
                  <Check class="w-3.5 h-3.5 shrink-0" />
                  <span>{{ t.extras.shareCopied }}</span>
                </template>
              </MotionStateButton>

              <DropdownMenu
                v-model="sortBy"
                :options="sortOptions"
                :label="t.filters.sortBest"
                align="right"
                compact
              >
                <template #icon>
                  <ArrowUpDown class="w-3.5 h-3.5 text-[var(--ink-muted)]" />
                </template>
              </DropdownMenu>
            </div>
          </div>

          <TransitionGroup
            v-if="filteredResults.length > 0 && filteredResults.length <= 45"
            name="row-morph"
            tag="div"
            class="relative rounded-[20px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden"
          >
            <DomainRow
              v-for="(item, idx) in filteredResults"
              :key="item.domain"
              :item="item"
              :index="idx"
              :saved="savedSet.has(item.domain)"
              @toggle-save="toggleSave"
              @inspect="(it) => (inspectedDomain = it)"
            />
          </TransitionGroup>

          <div
            v-else-if="filteredResults.length > 45"
            class="relative rounded-[20px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden"
          >
            <DomainRow
              v-for="(item, idx) in filteredResults"
              :key="item.domain"
              :item="item"
              :index="idx"
              :saved="savedSet.has(item.domain)"
              @toggle-save="toggleSave"
              @inspect="(it) => (inspectedDomain = it)"
            />
          </div>

          <div
            v-else-if="!isScanning"
            class="p-10 rounded-[20px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] text-center space-y-3"
          >
            <p class="text-base font-bold text-[var(--ink-primary)]">
              {{ t.results.noMatchTitle }}
            </p>
            <p class="text-sm text-[var(--ink-secondary)] max-w-md mx-auto">
              {{ t.results.noMatchSubtitle }}
            </p>
            <div class="mt-1 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                class="h-10 px-4 rounded-full bg-[var(--accent-solar)] hover:bg-[var(--accent-ember)] text-[var(--ink-on-accent)] text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
                @click="scanMoreIdeas(false)"
              >
                <Sparkles class="w-4 h-4" />
                <span>{{ t.results.scanMore }}</span>
              </button>
              <button
                type="button"
                class="h-10 px-4 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent-solar)]/55 hover:bg-[var(--bg-hover)] text-sm font-semibold text-[var(--ink-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer"
                @click="scanMoreIdeas(true)"
              >
                <Globe class="w-4 h-4 text-[var(--accent-solar)]" />
                <span>{{ t.results.sweepAll }}</span>
              </button>
            </div>
          </div>

          <!-- Optional Deeper Wave / Full Dictionary Sweep Trigger -->
          <div
            v-if="filteredResults.length > 0 && !isScanning"
            class="pt-1 flex flex-wrap items-center justify-center gap-2"
          >
            <button
              type="button"
              :disabled="isScanning"
              class="h-10.5 px-5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] hover:border-[var(--accent-solar)]/55 hover:bg-[var(--bg-hover)] disabled:opacity-60 text-sm font-semibold text-[var(--ink-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer"
              @click="scanMoreIdeas(false)"
            >
              <RefreshCw
                v-if="isScanningMore"
                class="w-3.5 h-3.5 text-[var(--accent-solar)] animate-spin"
              />
              <Sparkles v-else class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
              <span>{{ isScanningMore ? t.results.scanningMore : t.results.scanMore }}</span>
            </button>
            <button
              type="button"
              :disabled="isScanning"
              class="h-10.5 px-5 rounded-full border border-[var(--accent-solar)]/45 bg-[var(--accent-solar)]/10 hover:bg-[var(--accent-solar)]/16 disabled:opacity-60 text-sm font-semibold text-[var(--ink-primary)] inline-flex items-center gap-2 transition-colors cursor-pointer"
              @click="scanMoreIdeas(true)"
            >
              <Globe class="w-3.5 h-3.5 text-[var(--accent-solar)]" />
              <span>{{ t.results.sweepAll }}</span>
            </button>
          </div>
        </section>
      </div>

      <!-- Calm Guidance Card in Empty State -->
      <section v-else class="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3.5 text-left">
        <button
          type="button"
          class="p-5 rounded-[18px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/45 transition-colors text-left space-y-2 cursor-pointer"
          @click="patternOpen = true"
        >
          <p class="font-mono text-xs text-[var(--accent-solar)] uppercase tracking-wider">
            01 · {{ t.filters.pattern }}
          </p>
          <p class="text-base font-bold text-[var(--ink-primary)]">
            {{ t.patterns.positionsLabel }}
          </p>
          <p class="text-sm text-[var(--ink-secondary)] leading-relaxed">
            {{ t.patterns.positionsSubtext }}
          </p>
        </button>

        <button
          type="button"
          class="p-5 rounded-[18px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/45 transition-colors text-left space-y-2 cursor-pointer"
          @click="extensionsOpen = true"
        >
          <p class="font-mono text-xs text-[var(--accent-solar)] uppercase tracking-wider">
            02 · {{ t.filters.extensions }}
          </p>
          <p class="text-base font-bold text-[var(--ink-primary)]">
            {{ t.filters.extensionsTitle }}
          </p>
          <p class="text-sm text-[var(--ink-secondary)] leading-relaxed">
            {{ t.filters.extensionsSubtitle }}
          </p>
        </button>

        <button
          type="button"
          class="p-5 rounded-[18px] bg-[var(--bg-elevated)] border border-[var(--border-subtle)] hover:border-[var(--accent-solar)]/45 transition-colors text-left space-y-2 cursor-pointer"
          @click="onUpdateTones(['solar'])"
        >
          <p class="font-mono text-xs text-[var(--accent-solar)] uppercase tracking-wider">
            03 · {{ t.filters.vibe }}
          </p>
          <p class="text-base font-bold text-[var(--ink-primary)]">{{ t.filters.vibeTitle }}</p>
          <p class="text-sm text-[var(--ink-secondary)] leading-relaxed">
            {{ t.filters.vibeSubtitle }}
          </p>
        </button>
      </section>
    </main>

    <!-- Minimal Footer with Privacy Policy & Terms of Service -->
    <footer
      class="w-full max-w-[960px] mx-auto px-4 sm:px-6 pt-4 pb-[calc(88px+env(safe-area-inset-bottom,0px))] md:pb-[calc(18px+env(safe-area-inset-bottom,0px))] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ink-muted)] border-t border-[var(--border-subtle)]/60"
    >
      <span>{{ t.app.footerSpecimen }}</span>
      <nav class="flex flex-wrap items-center gap-4" aria-label="Footer">
        <button
          type="button"
          class="hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          @click="installGuideOpen = true"
        >
          {{ t.installGuide.link }}
        </button>
        <a
          href="?page=privacy"
          class="hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          @click.prevent="openLegalPage('privacy')"
        >
          {{ t.legal.privacyLink }}
        </a>
        <a
          href="?page=terms"
          class="hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          @click.prevent="openLegalPage('terms')"
        >
          {{ t.legal.termsLink }}
        </a>
      </nav>
    </footer>

    <!-- Liquid Glass Overlays -->
    <ExtensionsSheet
      :open="extensionsOpen"
      :selected="selectedTlds"
      @close="extensionsOpen = false"
      @update:selected="onUpdateTlds"
    />

    <PatternBuilder
      :open="patternOpen"
      :rules="rules"
      :presets="savedPresets"
      @close="patternOpen = false"
      @apply="onApplyPatternRules"
      @save-preset="handleSavePreset"
      @load-preset="handleLoadPreset"
      @delete-preset="handleDeletePreset"
    />

    <DomainInspector
      :domain="inspectedDomain"
      :saved="inspectedDomain ? savedSet.has(inspectedDomain.domain) : false"
      :preferred-languages="
        inspectedDomain?.language
          ? [inspectedDomain.language, ...selectedLanguages]
          : selectedLanguages
      "
      @close="inspectedDomain = null"
      @toggle-save="toggleSave"
      @explore-similar="exploreSimilarFromInspector"
      @updated="onInspectorUpdated"
    />

    <ShortlistDrawer
      :open="shortlistOpen"
      :items="shortlist"
      @close="shortlistOpen = false"
      @remove="removeShortlist"
      @update-note="updateShortlistNote"
      @clear-all="clearShortlist"
      @restore-all="restoreShortlist"
      @inspect="
        (item) => {
          shortlistOpen = false
          inspectedDomain = item
        }
      "
    />

    <MobileActionBar
      :tld-count="selectedTlds.length"
      :pattern-count="activePatternCount"
      :shortlist-count="shortlist.length"
      :hidden="anyOverlayOpen || updateAvailable"
      @search="focusSearchFromDock"
      @extensions="extensionsOpen = true"
      @pattern="patternOpen = true"
      @shortlist="shortlistOpen = true"
    />

    <ShortcutsModal :open="shortcutsOpen" @close="shortcutsOpen = false" />

    <InstallGuideModal
      :open="installGuideOpen"
      :can-prompt="Boolean(installPrompt)"
      @close="installGuideOpen = false"
      @install="
        () => {
          installGuideOpen = false
          void triggerPwaInstall()
        }
      "
    />

    <ConfirmModal
      :open="resetConfirmOpen"
      :title="t.resetConfirm.title"
      :message="t.resetConfirm.message"
      :confirm-label="t.resetConfirm.confirm"
      :cancel-label="t.resetConfirm.cancel"
      @confirm="confirmResetAllFilters"
      @cancel="resetConfirmOpen = false"
    />
  </div>
</template>

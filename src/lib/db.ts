import { createEmptyRules, type PatternRules } from '../engine/patterns'
import type { DomainResult } from '../engine/scanner'
import type { StyleTone, VibeId } from '../engine/suggest'
import { DEFAULT_TLDS } from '../engine/tlds'
import type { SimilarityAxis, SimilarityLangScope } from './similarity'

const DB_NAME = 'solis-domain-db'
const DB_VERSION = 1
const STORE_KV = 'kv'
const STORE_PRESETS = 'presets'

export interface WorkspaceState {
  query: string
  selectedTlds: string[]
  rules: PatternRules
  vibe: VibeId
  selectedTones?: StyleTone[]
  selectedLanguages?: string[]
  similarityAxes?: SimilarityAxis[]
  similarityScope?: SimilarityLangScope
  availabilityFilter: 'all' | 'available' | 'taken'
  sortBy: 'best' | 'shortest' | 'price'
  themeMode?: 'auto' | 'light' | 'dark'
  locale?: 'en-US' | 'nl' | 'ja'
  currencyMode?: string
}

export interface FilterPreset {
  id: string
  name: string
  createdAt: number
  selectedTlds: string[]
  rules: PatternRules
  vibe: VibeId
  selectedTones?: StyleTone[]
  selectedLanguages?: string[]
  similarityAxes?: SimilarityAxis[]
  similarityScope?: SimilarityLangScope
}

let dbPromise: Promise<IDBDatabase | null> | null = null

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV)
        }
        if (!db.objectStoreNames.contains(STORE_PRESETS)) {
          db.createObjectStore(STORE_PRESETS, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dbPromise
}

async function kvGet<T>(key: string): Promise<T | null> {
  const db = await openDb()
  if (db) {
    try {
      const val = await new Promise<T | null>((resolve) => {
        const tx = db.transaction(STORE_KV, 'readonly')
        const req = tx.objectStore(STORE_KV).get(key)
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null)
        req.onerror = () => resolve(null)
      })
      if (val !== null) return val
    } catch {
      /* Fall back to localStorage below. */
    }
  }
  try {
    const raw = localStorage.getItem(`solis-db:${key}`)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  const plain = JSON.parse(JSON.stringify(value)) as T
  const db = await openDb()
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_KV, 'readwrite')
        tx.objectStore(STORE_KV).put(plain, key)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      })
    } catch {
      /* Fall back to localStorage below. */
    }
  }
  try {
    localStorage.setItem(`solis-db:${key}`, JSON.stringify(plain))
  } catch {
    /* Restricted storage. */
  }
}

const VALID_STYLE_TONES = new Set<StyleTone>([
  'solar',
  'minimal',
  'tech',
  'nature',
  'craft',
  'playful',
])

const VALID_SIM_AXES = new Set<SimilarityAxis>(['look', 'sound', 'meaning'])

export async function loadWorkspaceState(): Promise<WorkspaceState | null> {
  const raw = await kvGet<Partial<WorkspaceState> & { vibe?: string }>('workspace')
  if (!raw) return null
  // Migrate any legacy static vibe values cleanly into selectedLanguages / selectedTones
  let selectedTones: StyleTone[] = Array.isArray(raw.selectedTones)
    ? raw.selectedTones.filter((t): t is StyleTone => VALID_STYLE_TONES.has(t as StyleTone))
    : []
  let selectedLanguages: string[] = Array.isArray(raw.selectedLanguages)
    ? raw.selectedLanguages.filter((c): c is string => typeof c === 'string' && c.length > 0)
    : []
  const similarityAxes: SimilarityAxis[] = Array.isArray(raw.similarityAxes)
    ? raw.similarityAxes.filter((a): a is SimilarityAxis => VALID_SIM_AXES.has(a as SimilarityAxis))
    : []
  const similarityScope: SimilarityLangScope =
    raw.similarityScope === 'selected' ? 'selected' : 'all'
  if (selectedTones.length === 0 && selectedLanguages.length === 0 && raw.vibe) {
    const legacyVibe = String(raw.vibe)
    if (legacyVibe === 'japanese') selectedLanguages = ['ja']
    else if (legacyVibe === 'dutch') selectedLanguages = ['nl']
    else if (legacyVibe === 'blend') selectedLanguages = ['en', 'nl', 'ja']
    else if (VALID_STYLE_TONES.has(legacyVibe as StyleTone)) {
      selectedTones = [legacyVibe as StyleTone]
    }
  }
  const cleanVibe: VibeId = selectedTones[0] ?? 'any'
  return {
    query: typeof raw.query === 'string' ? raw.query : '',
    selectedTlds:
      Array.isArray(raw.selectedTlds) && raw.selectedTlds.length > 0
        ? raw.selectedTlds
        : [...DEFAULT_TLDS],
    rules: raw.rules
      ? {
          ...createEmptyRules(),
          ...raw.rules,
          wordOrigin:
            raw.rules.wordOrigin === 'dictionary' || raw.rules.wordOrigin === 'invented'
              ? raw.rules.wordOrigin
              : raw.rules.realWordsOnly
                ? 'dictionary'
                : 'any',
          soundFeel:
            raw.rules.soundFeel === 'grounded' ||
            raw.rules.soundFeel === 'crisp' ||
            raw.rules.soundFeel === 'flowing'
              ? raw.rules.soundFeel
              : 'any',
        }
      : createEmptyRules(),
    vibe: cleanVibe,
    selectedTones,
    selectedLanguages,
    similarityAxes,
    similarityScope,
    availabilityFilter:
      raw.availabilityFilter === 'available' || raw.availabilityFilter === 'taken'
        ? raw.availabilityFilter
        : 'all',
    sortBy: raw.sortBy === 'shortest' || raw.sortBy === 'price' ? raw.sortBy : 'best',
    themeMode:
      raw.themeMode === 'auto' || raw.themeMode === 'light' || raw.themeMode === 'dark'
        ? raw.themeMode
        : undefined,
    locale:
      raw.locale === 'en-US' || raw.locale === 'nl' || raw.locale === 'ja' ? raw.locale : undefined,
    currencyMode: typeof raw.currencyMode === 'string' ? raw.currencyMode : undefined,
  }
}

export async function saveWorkspaceState(state: WorkspaceState): Promise<void> {
  await kvSet('workspace', state)
}

export async function loadShortlistDb(): Promise<DomainResult[]> {
  const items = await kvGet<DomainResult[]>('shortlist')
  if (Array.isArray(items)) return items
  // Migrate any legacy localStorage shortlist transparently
  try {
    const legacy = localStorage.getItem('solis-shortlist-v1')
    if (legacy) {
      const parsed = JSON.parse(legacy)
      if (Array.isArray(parsed)) return parsed as DomainResult[]
    }
  } catch {
    /* Ignore. */
  }
  return []
}

export async function saveShortlistDb(items: DomainResult[]): Promise<void> {
  await kvSet('shortlist', items)
}

export async function loadRecentDb(): Promise<string[]> {
  const items = await kvGet<string[]>('recent')
  if (Array.isArray(items)) return items.slice(0, 6)
  try {
    const legacy = localStorage.getItem('solis-recent-v1')
    if (legacy) {
      const parsed = JSON.parse(legacy)
      if (Array.isArray(parsed)) return (parsed as string[]).slice(0, 6)
    }
  } catch {
    /* Ignore. */
  }
  return []
}

export async function saveRecentDb(items: string[]): Promise<void> {
  await kvSet('recent', items.slice(0, 6))
}

export async function listPresetsDb(): Promise<FilterPreset[]> {
  const db = await openDb()
  if (db) {
    try {
      const all = await new Promise<FilterPreset[]>((resolve) => {
        const tx = db.transaction(STORE_PRESETS, 'readonly')
        const req = tx.objectStore(STORE_PRESETS).getAll()
        req.onsuccess = () => resolve((req.result as FilterPreset[]) ?? [])
        req.onerror = () => resolve([])
      })
      return all.sort((a, b) => b.createdAt - a.createdAt)
    } catch {
      /* Fall back below. */
    }
  }
  const fallback = await kvGet<FilterPreset[]>('presets-fallback')
  return Array.isArray(fallback) ? fallback.sort((a, b) => b.createdAt - a.createdAt) : []
}

export async function savePresetDb(preset: FilterPreset): Promise<void> {
  const plain = JSON.parse(JSON.stringify(preset)) as FilterPreset
  const db = await openDb()
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_PRESETS, 'readwrite')
        tx.objectStore(STORE_PRESETS).put(plain)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      })
      return
    } catch {
      /* Fall back below. */
    }
  }
  const existing = await listPresetsDb()
  const next = [plain, ...existing.filter((p) => p.id !== plain.id)]
  await kvSet('presets-fallback', next)
}

export async function deletePresetDb(id: string): Promise<void> {
  const db = await openDb()
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_PRESETS, 'readwrite')
        tx.objectStore(STORE_PRESETS).delete(id)
        tx.oncomplete = () => resolve()
        tx.onerror = () => resolve()
      })
      return
    } catch {
      /* Fall back below. */
    }
  }
  const existing = await listPresetsDb()
  await kvSet(
    'presets-fallback',
    existing.filter((p) => p.id !== id),
  )
}

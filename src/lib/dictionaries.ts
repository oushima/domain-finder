import { getLanguageProfile, WORLD_LANGUAGES } from './languages'

const DICT_CACHE_PREFIX = 'solaris-dict-v1:'
const ALL_CORE_CACHE_KEY = 'solaris-dict-v1:all-core'
const memoryCache = new Map<string, string[]>()
const memoryWordSet = new Set<string>()
const inFlight = new Map<string, Promise<string[]>>()
let allCoreCache: Map<string, string[]> | null = null
let allCoreInFlight: Promise<Map<string, string[]>> | null = null

let dictDbPromise: Promise<IDBDatabase | null> | null = null

function openDictDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  if (dictDbPromise) return dictDbPromise
  dictDbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open('solaris-dictionaries-db', 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('dicts')) {
          db.createObjectStore('dicts')
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
  return dictDbPromise
}

async function readDictFromIdb(code: string): Promise<string[] | null> {
  const db = await openDictDb()
  if (!db) return null
  try {
    const raw = await new Promise<string | null>((resolve) => {
      const tx = db.transaction('dicts', 'readonly')
      const req = tx.objectStore('dicts').get(DICT_CACHE_PREFIX + code)
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null)
      req.onerror = () => resolve(null)
    })
    if (!raw) return null
    const words = raw.split('\n').filter(Boolean)
    return words.length > 0 ? words : null
  } catch {
    return null
  }
}

async function writeDictToIdb(code: string, text: string): Promise<void> {
  const db = await openDictDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction('dicts', 'readwrite')
      tx.objectStore('dicts').put(text, DICT_CACHE_PREFIX + code)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* Ignore quota/private-mode storage errors. */
  }
}

function registerInMemory(code: string, words: string[]): string[] {
  memoryCache.set(code, words)
  for (let i = 0; i < words.length; i++) {
    memoryWordSet.add(words[i])
  }
  return words
}

/**
 * Lazy-loads the full clean dictionary for any of the 78 world languages
 * from `./dicts/<code>.txt`, caching permanently in memory and IndexedDB.
 */
export async function loadLanguageDictionary(code: string): Promise<string[]> {
  const clean = code.trim().toLowerCase()
  const cached = memoryCache.get(clean)
  if (cached) return cached

  const existing = inFlight.get(clean)
  if (existing) return existing

  const task = (async () => {
    try {
      const fromDb = await readDictFromIdb(clean)
      if (fromDb && fromDb.length > 0) {
        return registerInMemory(clean, fromDb)
      }
      if (typeof fetch === 'function') {
        const res = await fetch(`./dicts/${encodeURIComponent(clean)}.txt`, {
          headers: { Accept: 'text/plain' },
        })
        if (res.ok) {
          const text = await res.text()
          const words = text
            .split('\n')
            .map((w) => w.trim())
            .filter(Boolean)
          if (words.length > 0) {
            void writeDictToIdb(clean, text)
            return registerInMemory(clean, words)
          }
        }
      }
    } catch {
      /* Offline or test environment — fall back cleanly to built-in roots. */
    }
    const fallback = getLanguageProfile(clean)?.roots ?? []
    return registerInMemory(clean, fallback)
  })().finally(() => {
    inFlight.delete(clean)
  })

  inFlight.set(clean, task)
  return task
}

/**
 * Loads dictionaries for all selected languages in parallel before scanning.
 * When no specific language is selected, loads English (`en`) as the base dictionary.
 */
export async function loadDictionariesForScan(languages: string[]): Promise<Map<string, string[]>> {
  const targetCodes = languages.length > 0 ? Array.from(new Set(languages)) : ['en']
  const entries = await Promise.all(
    targetCodes.map(async (code) => [code, await loadLanguageDictionary(code)] as const),
  )
  return new Map(entries)
}

export function getCachedDictionary(code: string): string[] | undefined {
  return memoryCache.get(code.toLowerCase())
}

export function isLoadedDictionaryWord(word: string): boolean {
  return memoryWordSet.has(word)
}

function parseAllCoreText(raw: string): Map<string, string[]> {
  const map = new Map<string, string[]>()
  const lines = raw.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    const code = line.slice(0, colon).trim().toLowerCase()
    const words = line
      .slice(colon + 1)
      .split(',')
      .filter(Boolean)
    if (code && words.length > 0) {
      map.set(code, words)
      for (let j = 0; j < words.length; j++) {
        memoryWordSet.add(words[j])
      }
    }
  }
  return map
}

async function readAllCoreFromIdb(): Promise<string | null> {
  const db = await openDictDb()
  if (!db) return null
  try {
    return await new Promise<string | null>((resolve) => {
      const tx = db.transaction('dicts', 'readonly')
      const req = tx.objectStore('dicts').get(ALL_CORE_CACHE_KEY)
      req.onsuccess = () => resolve(typeof req.result === 'string' ? req.result : null)
      req.onerror = () => resolve(null)
    })
  } catch {
    return null
  }
}

async function writeAllCoreToIdb(raw: string): Promise<void> {
  const db = await openDictDb()
  if (!db) return
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction('dicts', 'readwrite')
      tx.objectStore('dicts').put(raw, ALL_CORE_CACHE_KEY)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    })
  } catch {
    /* Ignore quota/private-mode storage errors. */
  }
}

/**
 * Lazy-loads the compact 78-language core index (~190k real words across all 78 languages)
 * in a single request for cross-language Look / Sound / Meaning similarity search.
 * Cached permanently in memory and IndexedDB.
 */
export async function loadAllLanguagesCoreDictionaries(): Promise<Map<string, string[]>> {
  if (allCoreCache) return allCoreCache
  if (allCoreInFlight) return allCoreInFlight

  allCoreInFlight = (async () => {
    try {
      const fromDb = await readAllCoreFromIdb()
      if (fromDb) {
        const parsed = parseAllCoreText(fromDb)
        if (parsed.size > 0) {
          allCoreCache = parsed
          return parsed
        }
      }
      if (typeof fetch === 'function') {
        const res = await fetch('./dicts/all-core.txt', {
          headers: { Accept: 'text/plain' },
        })
        if (res.ok) {
          const text = await res.text()
          const parsed = parseAllCoreText(text)
          if (parsed.size > 0) {
            void writeAllCoreToIdb(text)
            allCoreCache = parsed
            return parsed
          }
        }
      }
    } catch {
      /* Offline or unit-test fallback below. */
    }
    const fallback = new Map<string, string[]>()
    for (const lang of WORLD_LANGUAGES) {
      const words = memoryCache.get(lang.code) ?? lang.roots
      fallback.set(lang.code, words)
      for (const w of words) memoryWordSet.add(w)
    }
    allCoreCache = fallback
    return fallback
  })().finally(() => {
    allCoreInFlight = null
  })

  return allCoreInFlight
}

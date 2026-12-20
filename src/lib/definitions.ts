export interface DefinitionSense {
  partOfSpeech: string
  definition: string
}

export interface WordDefinition {
  word: string
  language: string
  phonetic?: string
  senses: DefinitionSense[]
  synonyms?: string[]
  source: 'dictionaryapi' | 'wiktionary'
  wiktionaryUrl: string
}

const CACHE_KEY = 'solaris-word-defs-v1'
const memoryDefs = new Map<string, WordDefinition | null>()
let hydrated = false

function hydrateCache(): void {
  if (hydrated || typeof localStorage === 'undefined') return
  hydrated = true
  try {
    const raw = localStorage.getItem(CACHE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Record<string, WordDefinition | null>
    for (const [k, v] of Object.entries(parsed)) {
      memoryDefs.set(k, v)
    }
  } catch {
    /* Ignore storage errors. */
  }
}

function persistCache(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const out: Record<string, WordDefinition | null> = {}
    let count = 0
    for (const [k, v] of memoryDefs.entries()) {
      out[k] = v
      if (++count >= 200) break
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(out))
  } catch {
    /* Ignore quota errors. */
  }
}

export function stripHtml(html: string): string {
  return html
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim()
}

const INFLECTION_MARKERS = [
  'inflection of ',
  'genitive singular of ',
  'genitive plural of ',
  'dative singular of ',
  'dative plural of ',
  'dative / ablative ',
  'dative / locative ',
  'ablative singular of ',
  'ablative plural of ',
  'accusative singular of ',
  'accusative plural of ',
  'accusative supine of ',
  'vocative singular of ',
  'vocative plural of ',
  'nominative plural of ',
  'first-person singular ',
  'second-person singular ',
  'third-person singular ',
  'first-person plural ',
  'second-person plural ',
  'third-person plural ',
  'plural of ',
  'plural preterite ',
  'singular past ',
  'present active infinitive of ',
  'future active infinitive of ',
  'perfect passive participle of ',
  'present active participle of ',
  'present subjunctive of ',
  'conditional of ',
  'gerund of ',
  'supine of ',
]

export function isInflectionDefinition(text: string): boolean {
  const lower = text.toLowerCase()
  return INFLECTION_MARKERS.some((marker) => lower.includes(marker))
}

interface FreeDictEntry {
  word?: string
  phonetic?: string
  phonetics?: Array<{ text?: string }>
  meanings?: Array<{
    partOfSpeech?: string
    definitions?: Array<{ definition?: string }>
    synonyms?: string[]
  }>
}

async function fetchFreeDictionaryEn(
  word: string,
  signal: AbortSignal,
): Promise<WordDefinition | null> {
  try {
    const res = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      { signal, headers: { Accept: 'application/json' } },
    )
    if (!res.ok) return null
    const data = (await res.json()) as FreeDictEntry[]
    const entry = data?.[0]
    if (!entry?.meanings?.length) return null

    const senses: DefinitionSense[] = []
    const synSet = new Set<string>()
    for (const m of entry.meanings) {
      const pos = m.partOfSpeech ?? ''
      for (const s of m.synonyms ?? []) {
        if (s && synSet.size < 6) synSet.add(s)
      }
      for (const d of m.definitions ?? []) {
        const text = d.definition?.trim()
        if (text && senses.length < 4) {
          senses.push({ partOfSpeech: pos, definition: text })
        }
      }
      if (senses.length >= 4) break
    }
    if (senses.length === 0) return null

    const phonetic =
      entry.phonetic || entry.phonetics?.find((p) => p.text && p.text.trim())?.text || undefined

    return {
      word,
      language: 'English',
      phonetic,
      senses,
      synonyms: Array.from(synSet),
      source: 'dictionaryapi',
      wiktionaryUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
    }
  } catch {
    return null
  }
}

interface WiktRestEntry {
  partOfSpeech?: string
  language?: string
  definitions?: Array<{ definition?: string }>
}

async function fetchWiktionaryMultilingual(
  word: string,
  preferredLangCodes: string[],
  signal: AbortSignal,
): Promise<WordDefinition | null> {
  try {
    const res = await fetch(
      `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
      { signal, headers: { Accept: 'application/json' } },
    )
    if (!res.ok) return null
    const data = (await res.json()) as Record<string, WiktRestEntry[]>
    const keys = Object.keys(data)
    if (keys.length === 0) return null

    // Prioritize user-selected language(s) first, then English, then any available language
    const orderedKeys = [
      ...preferredLangCodes.filter((c) => Boolean(data[c])),
      ...(data.en ? ['en'] : []),
      ...keys.filter((k) => k !== 'en' && !preferredLangCodes.includes(k)),
    ]

    for (const langKey of orderedKeys) {
      const entries = data[langKey]
      if (!Array.isArray(entries) || entries.length === 0) continue
      const senses: DefinitionSense[] = []
      let languageName = entries[0]?.language || langKey.toUpperCase()
      for (const e of entries) {
        if (e.language) languageName = e.language
        const pos = e.partOfSpeech ?? ''
        for (const d of e.definitions ?? []) {
          const clean = stripHtml(d.definition ?? '')
          if (clean && clean.length >= 3 && senses.length < 4) {
            senses.push({ partOfSpeech: pos, definition: clean })
          }
        }
        if (senses.length >= 4) break
      }
      if (senses.length > 0) {
        return {
          word,
          language: languageName,
          senses,
          source: 'wiktionary',
          wiktionaryUrl: `https://en.wiktionary.org/wiki/${encodeURIComponent(word)}`,
        }
      }
    }
    return null
  } catch {
    return null
  }
}

/**
 * Looks up the live dictionary definition for any domain stem across English and
 * multilingual Wiktionary entries, caching locally so repeat lookups are instant.
 */
export async function lookupWordDefinition(
  stem: string,
  preferredLangCodes: string[] = [],
  signal?: AbortSignal,
): Promise<WordDefinition | null> {
  hydrateCache()
  const clean = stem.trim().toLowerCase()
  if (!clean || !/^[a-z]+$/.test(clean) || clean.length < 2) return null

  const cacheKey = `${clean}:${preferredLangCodes.slice().sort().join(',')}`
  if (memoryDefs.has(cacheKey)) {
    return memoryDefs.get(cacheKey) ?? null
  }

  const controller = new AbortController()
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  const timer =
    typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 5000) : 0

  try {
    // If user selected non-English language(s), try Wiktionary multilingual first so Dutch/Japanese/etc. meanings appear first
    const preferNonEnglish = preferredLangCodes.some((c) => c !== 'en')
    let result: WordDefinition | null = null

    if (preferNonEnglish) {
      result = await fetchWiktionaryMultilingual(clean, preferredLangCodes, controller.signal)
      if (!result && !controller.signal.aborted) {
        result = await fetchFreeDictionaryEn(clean, controller.signal)
      }
    } else {
      result = await fetchFreeDictionaryEn(clean, controller.signal)
      if (!result && !controller.signal.aborted) {
        result = await fetchWiktionaryMultilingual(clean, preferredLangCodes, controller.signal)
      }
    }

    if (!controller.signal.aborted) {
      memoryDefs.set(cacheKey, result)
      persistCache()
    }
    return result
  } finally {
    if (timer) window.clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}

export interface BatchDefinitionPresence {
  hasDefinition: boolean
  summary?: string
}

const batchPresenceCache = new Map<string, BatchDefinitionPresence>()

const LANG_NAME_BY_CODE: Record<string, string> = {
  en: 'English',
  la: 'Latin',
  el: 'Greek',
  nl: 'Dutch',
  ja: 'Japanese',
  fr: 'French',
  de: 'German',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  sv: 'Swedish',
  no: 'Norwegian',
  da: 'Danish',
  fi: 'Finnish',
  pl: 'Polish',
  ru: 'Russian',
  tr: 'Turkish',
  ar: 'Arabic',
  he: 'Hebrew',
  ko: 'Korean',
  zh: 'Chinese',
  hi: 'Hindi',
  sa: 'Sanskrit',
}

function cleanWikiGloss(raw: string): string {
  return raw
    .replace(/\{\{lb\|[^|}]+\|([^}]+)\}\}/g, (_, tags: string) => `(${tags.replace(/\|/g, ', ')})`)
    .replace(/\{\{(?:inflection of|form of)\|[^|}]+\|([^|}]+)[^}]*\}\}/g, 'inflection of $1')
    .replace(
      /\{\{(?:alt form|alternative form of|alt spelling of)\|[^|}]+\|([^|}]+)[^}]*\}\}/g,
      'alternative form of $1',
    )
    .replace(/\{\{(?:l|m)\|[^|}]+\|([^|}]+)[^}]*\}\}/g, '$1')
    .replace(/\{\{gloss\|([^}]+)\}\}/g, '($1)')
    .replace(/\{\{taxlink\|([^|}]+)[^}]*\}\}/g, '$1')
    .replace(/\{\{[^}]+\}\}/g, '')
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, '$1')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/'{2,}/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;:-]+|[\s,;:-]+$/g, '')
    .trim()
}

export function extractWikitextGloss(
  wikitext: string,
  preferredLangCodes: string[] = [],
): string | undefined {
  if (!wikitext) return undefined

  const preferredNames = preferredLangCodes
    .map((c) => LANG_NAME_BY_CODE[c.toLowerCase()])
    .filter((n): n is string => Boolean(n))
  if (!preferredNames.includes('English')) preferredNames.push('English')

  const pickSection = (): string => {
    for (const langName of preferredNames) {
      const re = new RegExp(`==\\s*${langName}\\s*==\\n([\\s\\S]*?)(?:\\n==[^=]|$)`)
      const m = re.exec(wikitext)
      if (m?.[1]) return m[1]
    }
    return wikitext
  }

  const section = pickSection()
  const posRe =
    /===\s*(Noun|Verb|Adjective|Adverb|Proper noun|Interjection|Conjunction|Pronoun|Particle|Determiner|Participle)\s*===\n([\s\S]*?)(?:\n===|$)/
  const posMatch = posRe.exec(section)
  const pos = posMatch?.[1] ?? ''
  const body = posMatch?.[2] ?? section

  for (const line of body.split('\n')) {
    if (line.startsWith('# ') && !line.startsWith('#:') && !line.startsWith('#*')) {
      const gloss = cleanWikiGloss(line.slice(2))
      if (gloss.length >= 3) {
        const prefixed = pos ? `(${pos}) ${gloss}` : gloss
        return prefixed.length > 115 ? `${prefixed.slice(0, 114)}…` : prefixed
      }
    }
  }
  return undefined
}

interface MediaWikiBatchResponse {
  query?: {
    pages?: Record<
      string,
      {
        title?: string
        missing?: string
        revisions?: Array<{
          slots?: {
            main?: {
              '*'?: string
            }
          }
        }>
      }
    >
  }
}

/**
 * Checks dictionary definition presence & concise glosses for up to hundreds of domain stems
 * using Wikimedia's 50-title batch API (CORS-enabled via `origin=*`), avoiding rate limits.
 */
export async function batchCheckDefinitions(
  stems: string[],
  preferredLangCodes: string[] = [],
  signal?: AbortSignal,
): Promise<Map<string, BatchDefinitionPresence>> {
  const out = new Map<string, BatchDefinitionPresence>()
  const langKey = preferredLangCodes.slice().sort().join(',')
  const toFetch: string[] = []
  const seen = new Set<string>()

  for (const raw of stems) {
    const clean = raw.trim().toLowerCase()
    if (!clean || !/^[a-z]+$/.test(clean) || clean.length < 2) {
      if (clean) out.set(clean, { hasDefinition: false })
      continue
    }
    if (seen.has(clean)) continue
    seen.add(clean)
    const cacheKey = `${clean}:${langKey}`
    const cached = batchPresenceCache.get(cacheKey)
    if (cached) {
      out.set(clean, cached)
      continue
    }
    const existingDef = memoryDefs.get(cacheKey)
    if (existingDef !== undefined) {
      const first = existingDef?.senses[0]
      const summary = first
        ? `${first.partOfSpeech ? `(${first.partOfSpeech}) ` : ''}${first.definition}`.slice(0, 115)
        : undefined
      const entry: BatchDefinitionPresence = { hasDefinition: Boolean(existingDef), summary }
      batchPresenceCache.set(cacheKey, entry)
      out.set(clean, entry)
      continue
    }
    toFetch.push(clean)
  }

  for (let i = 0; i < toFetch.length && !signal?.aborted; i += 50) {
    const chunk = toFetch.slice(i, i + 50)
    const params = new URLSearchParams({
      action: 'query',
      titles: chunk.join('|'),
      prop: 'revisions',
      rvprop: 'content',
      rvslots: 'main',
      format: 'json',
      origin: '*',
    })
    try {
      const res = await fetch(`https://en.wiktionary.org/w/api.php?${params.toString()}`, {
        signal,
        headers: { Accept: 'application/json' },
      })
      if (!res.ok || signal?.aborted) continue
      const data = (await res.json()) as MediaWikiBatchResponse
      if (signal?.aborted) break
      const pages = Object.values(data.query?.pages ?? {})
      const foundTitles = new Set<string>()
      for (const page of pages) {
        const title = (page.title ?? '').toLowerCase()
        if (!title) continue
        foundTitles.add(title)
        const content = page.revisions?.[0]?.slots?.main?.['*'] ?? ''
        const missing = page.missing !== undefined || !content
        const summary = missing ? undefined : extractWikitextGloss(content, preferredLangCodes)
        const entry: BatchDefinitionPresence = {
          hasDefinition: !missing && Boolean(summary),
          summary,
        }
        batchPresenceCache.set(`${title}:${langKey}`, entry)
        out.set(title, entry)
      }
      for (const word of chunk) {
        if (!foundTitles.has(word)) {
          const entry: BatchDefinitionPresence = { hasDefinition: false }
          batchPresenceCache.set(`${word}:${langKey}`, entry)
          out.set(word, entry)
        }
      }
    } catch {
      if (signal?.aborted) break
    }
  }

  return out
}

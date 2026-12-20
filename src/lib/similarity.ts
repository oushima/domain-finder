import { isVowel, sanitizeStem } from '../engine/patterns'
import { WORLD_LANGUAGES } from './languages'

export type SimilarityAxis = 'look' | 'sound' | 'meaning'
export type SimilarityLangScope = 'all' | 'selected'

export interface SimilarWordMatch {
  stem: string
  language?: string
  lookScore: number
  soundScore: number
  meaningScore: number
  compositeScore: number
  matchedAxes: SimilarityAxis[]
  isRealWord: boolean
}

const VALID_LANG_CODES = new Set(WORLD_LANGUAGES.map((l) => l.code))

const WIKT_LANG_MAP: Record<string, string> = {
  cmn: 'zh',
  yue: 'zh',
  zh: 'zh',
  nb: 'no',
  nn: 'no',
  no: 'no',
  sh: 'hr',
  fil: 'tl',
  iw: 'he',
  in: 'id',
}

function normalizeLangCode(raw: string): string | null {
  const clean = raw.trim().toLowerCase()
  const mapped = WIKT_LANG_MAP[clean] ?? clean
  return VALID_LANG_CODES.has(mapped) ? mapped : null
}

// ---------------------------------------------------------------------------
// 1. Typographic Look Similarity (0-100)
// ---------------------------------------------------------------------------

function letterShapeClass(ch: string): string {
  switch (ch) {
    case 'b':
    case 'd':
    case 'f':
    case 'h':
    case 'k':
    case 'l':
    case 't':
      return 'A' // ascender
    case 'g':
    case 'j':
    case 'p':
    case 'q':
    case 'y':
      return 'D' // descender
    case 'a':
    case 'c':
    case 'e':
    case 'o':
    case 's':
    case 'u':
      return 'R' // round / curved
    default:
      return 'V' // vertical / angular
  }
}

function visualSilhouette(word: string): string {
  let out = ''
  for (let i = 0; i < word.length; i++) {
    out += letterShapeClass(word[i])
  }
  return out
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let best = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        best = Math.min(best, dp[i - 2][j - 2] + 1)
      }
      dp[i][j] = best
    }
  }
  return dp[m][n]
}

function bigramDice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0
  const mapA = new Map<string, number>()
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2)
    mapA.set(bg, (mapA.get(bg) ?? 0) + 1)
  }
  let shared = 0
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2)
    const count = mapA.get(bg) ?? 0
    if (count > 0) {
      shared++
      mapA.set(bg, count - 1)
    }
  }
  return (2 * shared) / (a.length - 1 + (b.length - 1))
}

export function computeLookSimilarity(seed: string, cand: string): number {
  const a = sanitizeStem(seed)
  const b = sanitizeStem(cand)
  if (!a || !b) return 0
  if (a === b) return 100

  const maxLen = Math.max(a.length, b.length)
  const editSim = Math.max(0, 1 - damerauLevenshtein(a, b) / maxLen)
  const bgSim = bigramDice(a, b)

  const silA = visualSilhouette(a)
  const silB = visualSilhouette(b)
  const silSim = Math.max(0, 1 - damerauLevenshtein(silA, silB) / maxLen)

  const lenDiff = Math.abs(a.length - b.length)
  const lenScore = Math.max(0, 1 - lenDiff / Math.max(4, a.length))

  let anchor = 0
  if (a[0] === b[0]) anchor += 0.45
  if (a.length >= 2 && b.length >= 2 && a.slice(0, 2) === b.slice(0, 2)) anchor += 0.25
  if (a[a.length - 1] === b[b.length - 1]) anchor += 0.3

  const raw = editSim * 40 + bgSim * 24 + silSim * 18 + lenScore * 10 + anchor * 8
  return Math.max(0, Math.min(99, Math.round(raw)))
}

// ---------------------------------------------------------------------------
// 2. Multilingual Phonetic / Sound Similarity (0-100)
// ---------------------------------------------------------------------------

export function phoneticNormalize(word: string): string {
  let s = sanitizeStem(word)
  if (!s) return ''
  // Normalize cross-language phonetic digraphs and clusters
  s = s
    .replace(/sch/g, 'S')
    .replace(/ph/g, 'f')
    .replace(/qu/g, 'kw')
    .replace(/ck/g, 'k')
    .replace(/ch|sh/g, 'S')
    .replace(/th/g, 'T')
    .replace(/wh/g, 'w')
    .replace(/^kn/g, 'n')
    .replace(/^wr/g, 'r')
    .replace(/gh/g, '')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/x/g, 'ks')
    .replace(/ts|tz|z/g, 's')
    .replace(/w/g, 'v')
    .replace(/eu|yu|ju/g, 'yu')
    .replace(/ae|oe|ei|ie|ee/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/au|aw/g, 'o')
    .replace(/y/g, 'i')
    .replace(/j/g, 'y')
    .replace(/([a-zST])\1+/g, '$1')
  return s
}

function vowelMelody(word: string): string {
  let out = ''
  let prevVowel = false
  for (let i = 0; i < word.length; i++) {
    const ch = word[i]
    const v = isVowel(ch)
    if (v && !prevVowel) {
      out += ch === 'y' ? 'i' : ch
    }
    prevVowel = v
  }
  return out
}

function sharedSuffixLen(a: string, b: string): number {
  let n = 0
  let i = a.length - 1
  let j = b.length - 1
  while (i >= 0 && j >= 0 && a[i] === b[j]) {
    n++
    i--
    j--
  }
  return n
}

export function computeSoundSimilarity(seed: string, cand: string): number {
  const a = sanitizeStem(seed)
  const b = sanitizeStem(cand)
  if (!a || !b) return 0
  if (a === b) return 100

  const pa = phoneticNormalize(a)
  const pb = phoneticNormalize(b)
  if (!pa || !pb) return 0
  if (pa === pb) return 99 // e.g. euphoria === euforia

  const maxP = Math.max(pa.length, pb.length)
  const phonEdit = Math.max(0, 1 - damerauLevenshtein(pa, pb) / maxP)
  const phonBg = bigramDice(pa, pb)

  // Vowel cadence & syllable rhythm
  const va = vowelMelody(a)
  const vb = vowelMelody(b)
  const maxV = Math.max(va.length, vb.length, 1)
  const vowelSim = Math.max(0, 1 - damerauLevenshtein(va, vb) / maxV)
  const sylDiff = Math.abs(va.length - vb.length)
  const sylBonus = sylDiff === 0 ? 1 : sylDiff === 1 ? 0.55 : 0.1

  // Rhyme / phonetic ending similarity
  const suf = sharedSuffixLen(pa, pb)
  const rhymeSim = suf >= 4 ? 1 : suf === 3 ? 0.85 : suf === 2 ? 0.55 : suf === 1 ? 0.18 : 0

  // Opening sound match
  const onsetBonus = pa.slice(0, 2) === pb.slice(0, 2) ? 1 : pa[0] === pb[0] ? 0.55 : 0

  const raw =
    phonEdit * 34 + phonBg * 16 + vowelSim * 16 + sylBonus * 6 + rhymeSim * 20 + onsetBonus * 8
  return Math.max(0, Math.min(99, Math.round(raw)))
}

// ---------------------------------------------------------------------------
// 3. Lightweight Multilingual Script-to-Latin Romanizer (for Wiktionary translations)
// ---------------------------------------------------------------------------

const SPECIAL_LATIN: Record<string, string> = {
  ß: 'ss',
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
}

const GREEK_MAP: Record<string, string> = {
  α: 'a',
  β: 'v',
  γ: 'g',
  δ: 'd',
  ε: 'e',
  ζ: 'z',
  η: 'i',
  θ: 'th',
  ι: 'i',
  κ: 'k',
  λ: 'l',
  μ: 'm',
  ν: 'n',
  ξ: 'x',
  ο: 'o',
  π: 'p',
  ρ: 'r',
  σ: 's',
  ς: 's',
  τ: 't',
  υ: 'u',
  φ: 'f',
  χ: 'ch',
  ψ: 'ps',
  ω: 'o',
}

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'yo',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'kh',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'shch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
  є: 'ye',
  і: 'i',
  ї: 'yi',
  ґ: 'g',
  ј: 'j',
  љ: 'lj',
  њ: 'nj',
  ћ: 'c',
  ђ: 'dj',
  џ: 'dz',
  ў: 'u',
}

export function romanizeToStem(raw: string): string {
  // Handle Wiktionary tr fields like "たこうかん, takōkan" or "kōfuku (こうふく)"
  const stripped = raw.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ')
  const segments = stripped.split(/[,;/]+/).map((s) => s.trim())
  // Prefer a segment containing Latin letters if present (e.g. Hepburn/Pinyin romanization)
  const chosen = segments.find((seg) => /[A-Za-z]/.test(seg)) ?? segments[0] ?? ''
  if (!chosen || chosen.includes(' ')) {
    // Reject multi-word phrases for clean single-word domain matches
    if (chosen.trim().includes(' ')) return ''
  }

  const lower = chosen
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
  let out = ''
  for (let i = 0; i < lower.length; i++) {
    const ch = lower[i]
    if (ch >= 'a' && ch <= 'z') {
      out += ch
    } else if (SPECIAL_LATIN[ch] !== undefined) {
      out += SPECIAL_LATIN[ch]
    } else if (GREEK_MAP[ch] !== undefined) {
      out += GREEK_MAP[ch]
    } else if (CYRILLIC_MAP[ch] !== undefined) {
      out += CYRILLIC_MAP[ch]
    }
  }
  return out.length >= 3 && out.length <= 14 ? out : ''
}

// ---------------------------------------------------------------------------
// 4. Remote Semantic, Phonetic & Translation Cloud (Datamuse + Wiktionary)
// ---------------------------------------------------------------------------

interface RemoteCloud {
  meaning: Array<{ stem: string; score: number; language: string }>
  sound: Array<{ stem: string; score: number; language: string }>
  look: Array<{ stem: string; score: number; language: string }>
}

const cloudMemoryCache = new Map<string, RemoteCloud>()

function cleanSingleWord(raw: string): string {
  const t = raw.trim().toLowerCase()
  if (!t || t.includes(' ') || t.includes('-')) return ''
  const s = romanizeToStem(t)
  return s.length >= 3 && s.length <= 14 ? s : ''
}

async function fetchDatamuseList(
  params: string,
  signal: AbortSignal,
): Promise<Array<{ word: string; score?: number }>> {
  try {
    const res = await fetch(`https://api.datamuse.com/words?${params}`, {
      signal,
      headers: { Accept: 'application/json' },
    })
    if (!res.ok) return []
    const data = (await res.json()) as Array<{ word?: string; score?: number }>
    return data
      .filter((x): x is { word: string; score?: number } => typeof x.word === 'string')
      .map((x) => ({ word: x.word, score: x.score }))
  } catch {
    return []
  }
}

async function resolveEnglishGloss(seed: string, signal: AbortSignal): Promise<string | null> {
  try {
    const res = await fetch(
      `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(seed)}`,
      { signal, headers: { Accept: 'application/json' } },
    )
    if (!res.ok) return null
    const data = (await res.json()) as Record<
      string,
      Array<{ definitions?: Array<{ definition?: string }> }>
    >
    for (const [langKey, entries] of Object.entries(data)) {
      if (langKey === 'en' || !Array.isArray(entries)) continue
      for (const entry of entries) {
        for (const def of entry.definitions ?? []) {
          const text = (def.definition ?? '')
            .replace(/<[^>]+>/g, ' ')
            .replace(/[^a-zA-Z\s,]/g, ' ')
            .toLowerCase()
          const tokens = text
            .split(/[\s,]+/)
            .filter(
              (w) =>
                w.length >= 4 &&
                w.length <= 12 &&
                ![
                  'form',
                  'plural',
                  'singular',
                  'tense',
                  'verb',
                  'noun',
                  'with',
                  'from',
                  'that',
                  'this',
                  'state',
                  'having',
                  'being',
                  'something',
                  'someone',
                  'person',
                  'thing',
                  'used',
                  'refer',
                  'meaning',
                  'also',
                  'especially',
                ].includes(w),
            )
          if (tokens[0]) return tokens[0]
        }
      }
    }
    return null
  } catch {
    return null
  }
}

async function fetchWiktionaryTranslations(
  englishWord: string,
  signal: AbortSignal,
): Promise<Array<{ stem: string; language: string }>> {
  try {
    const url = `https://en.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(englishWord)}&prop=wikitext&format=json&origin=*`
    const res = await fetch(url, { signal, headers: { Accept: 'application/json' } })
    if (!res.ok) return []
    const json = (await res.json()) as { parse?: { wikitext?: { '*'?: string } } }
    const wt = json.parse?.wikitext?.['*'] ?? ''
    if (!wt) return []

    const out: Array<{ stem: string; language: string }> = []
    const regex = /\{\{t\+?(?:\|[^}]+)\}\}/g
    let match: RegExpExecArray | null
    while ((match = regex.exec(wt)) !== null) {
      const inner = match[0].slice(2, -2)
      const parts = inner.split('|')
      if (parts.length < 3) continue
      const lang = normalizeLangCode(parts[1])
      if (!lang) continue
      const wordField = parts[2].trim()
      let trField = ''
      for (let i = 3; i < parts.length; i++) {
        if (parts[i].startsWith('tr=')) {
          trField = parts[i].slice(3).trim()
          break
        }
      }
      const stem = romanizeToStem(trField || wordField)
      if (stem) {
        out.push({ stem, language: lang })
      }
    }
    return out
  } catch {
    return []
  }
}

function withTimeout(parent: AbortSignal, ms: number): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController()
  const onAbort = () => ctrl.abort()
  if (parent.aborted) ctrl.abort()
  else parent.addEventListener('abort', onAbort, { once: true })
  const timer = typeof window !== 'undefined' ? window.setTimeout(() => ctrl.abort(), ms) : 0
  return {
    signal: ctrl.signal,
    done: () => {
      if (timer) window.clearTimeout(timer)
      parent.removeEventListener('abort', onAbort)
    },
  }
}

export async function fetchRemoteSimilarityCloud(
  seed: string,
  axes: SimilarityAxis[],
  needMultilingual: boolean,
  parentSignal: AbortSignal,
): Promise<RemoteCloud> {
  const cleanSeed = sanitizeStem(seed)
  const empty: RemoteCloud = { meaning: [], sound: [], look: [] }
  if (!cleanSeed || axes.length === 0 || typeof fetch !== 'function') return empty

  const key = `${cleanSeed}:${axes.slice().sort().join(',')}:${needMultilingual ? 'multi' : 'en'}`
  const cached = cloudMemoryCache.get(key)
  if (cached) return cached

  const { signal, done } = withTimeout(parentSignal, 4200)
  try {
    const wantMeaning = axes.includes('meaning')
    const wantSound = axes.includes('sound')
    const wantLook = axes.includes('look')

    const [mlRaw, synRaw, trgRaw, slRaw, nryRaw, spRaw] = await Promise.all([
      wantMeaning ? fetchDatamuseList(`ml=${encodeURIComponent(cleanSeed)}&max=100`, signal) : [],
      wantMeaning
        ? fetchDatamuseList(`rel_syn=${encodeURIComponent(cleanSeed)}&max=40`, signal)
        : [],
      wantMeaning
        ? fetchDatamuseList(`rel_trg=${encodeURIComponent(cleanSeed)}&max=30`, signal)
        : [],
      wantSound ? fetchDatamuseList(`sl=${encodeURIComponent(cleanSeed)}&max=60`, signal) : [],
      wantSound ? fetchDatamuseList(`rel_nry=${encodeURIComponent(cleanSeed)}&max=35`, signal) : [],
      wantLook ? fetchDatamuseList(`sp=${encodeURIComponent(cleanSeed)}&max=60`, signal) : [],
    ])

    let meaningSeed = cleanSeed
    let meaningItems = [...synRaw, ...mlRaw]
    // If user typed a non-English seed (e.g. Dutch "geluk" or Japanese "hikari"), pivot via Wiktionary gloss
    if (wantMeaning && meaningItems.length < 3 && !signal.aborted) {
      const gloss = await resolveEnglishGloss(cleanSeed, signal)
      if (gloss && !signal.aborted) {
        meaningSeed = gloss
        meaningItems = await fetchDatamuseList(`ml=${encodeURIComponent(gloss)}&max=55`, signal)
      }
    }

    const meaningMap = new Map<string, { stem: string; score: number; language: string }>()
    const addMeaning = (stem: string, score: number, language: string) => {
      if (!stem || stem === cleanSeed) return
      const existing = meaningMap.get(stem)
      if (!existing || score > existing.score) {
        meaningMap.set(stem, { stem, score, language })
      }
    }

    if (meaningSeed !== cleanSeed) {
      addMeaning(meaningSeed, 95, 'en')
    }
    meaningItems.forEach((item, idx) => {
      const stem = cleanSingleWord(item.word)
      if (stem) {
        const sc = Math.max(58, Math.round(96 - idx * 0.65))
        addMeaning(stem, sc, 'en')
      }
    })
    trgRaw.forEach((item, idx) => {
      const stem = cleanSingleWord(item.word)
      if (stem) {
        const sc = Math.max(52, Math.round(78 - idx * 0.9))
        addMeaning(stem, sc, 'en')
      }
    })

    // Pull multilingual translations from Wiktionary for the seed + top 3 semantic neighbors
    if (wantMeaning && needMultilingual && !signal.aborted) {
      const pivotWords = [
        meaningSeed,
        ...meaningItems
          .map((x) => cleanSingleWord(x.word))
          .filter((w) => w && w !== meaningSeed && w !== cleanSeed)
          .slice(0, 5),
      ]
      const uniquePivots = Array.from(new Set(pivotWords))
      const transBatches = await Promise.all(
        uniquePivots.map((w) => fetchWiktionaryTranslations(w, signal)),
      )
      transBatches.forEach((batch, batchIdx) => {
        const baseScore = batchIdx === 0 ? 94 : Math.max(72, 86 - batchIdx * 4)
        for (const entry of batch) {
          addMeaning(entry.stem, baseScore, entry.language)
        }
      })
    }

    const sound: Array<{ stem: string; score: number; language: string }> = []
    slRaw.forEach((item, idx) => {
      const stem = cleanSingleWord(item.word)
      if (stem && stem !== cleanSeed) {
        sound.push({ stem, score: Math.max(62, 95 - idx), language: 'en' })
      }
    })
    nryRaw.forEach((item, idx) => {
      const stem = cleanSingleWord(item.word)
      if (stem && stem !== cleanSeed) {
        sound.push({ stem, score: Math.max(58, 84 - idx), language: 'en' })
      }
    })

    const look: Array<{ stem: string; score: number; language: string }> = []
    spRaw.forEach((item, idx) => {
      const stem = cleanSingleWord(item.word)
      if (stem && stem !== cleanSeed) {
        look.push({ stem, score: Math.max(62, 94 - idx), language: 'en' })
      }
    })

    const result: RemoteCloud = {
      meaning: Array.from(meaningMap.values()),
      sound,
      look,
    }
    if (!parentSignal.aborted) {
      cloudMemoryCache.set(key, result)
    }
    return result
  } finally {
    done()
  }
}

// ---------------------------------------------------------------------------
// 5. Fast 2-Stage Cross-Language Dictionary Similarity Search
// ---------------------------------------------------------------------------

function passesFastPrefilter(
  seed: string,
  seedPhon: string,
  seedBigrams: Set<string>,
  seedEnd2: string,
  word: string,
): boolean {
  const lenDiff = Math.abs(word.length - seed.length)
  if (lenDiff > 4) return false
  if (word[0] === seed[0]) return true
  if (seedEnd2 && word.endsWith(seedEnd2)) return true
  if (seedPhon.length >= 2 && word.endsWith(seedPhon.slice(-2))) return true
  let shared = 0
  for (let i = 0; i < word.length - 1; i++) {
    if (seedBigrams.has(word.slice(i, i + 2))) {
      shared++
      if (shared >= 2) return true
    }
  }
  return false
}

export async function fetchMultiSeedSimilarityCloud(
  seeds: string[],
  axes: SimilarityAxis[],
  needMultilingual: boolean,
  parentSignal: AbortSignal,
): Promise<RemoteCloud> {
  const cleanSeeds = Array.from(
    new Set(seeds.map((s) => sanitizeStem(s)).filter((s) => s.length >= 2)),
  ).slice(0, 4)
  if (cleanSeeds.length === 0) return { meaning: [], sound: [], look: [] }
  if (cleanSeeds.length === 1) {
    return fetchRemoteSimilarityCloud(cleanSeeds[0], axes, needMultilingual, parentSignal)
  }
  const clouds = await Promise.all(
    cleanSeeds.map((s) => fetchRemoteSimilarityCloud(s, axes, needMultilingual, parentSignal)),
  )
  const seedSet = new Set(cleanSeeds)
  const mergeList = (lists: Array<Array<{ stem: string; score: number; language: string }>>) => {
    const map = new Map<string, { stem: string; score: number; language: string; hits: number }>()
    for (const list of lists) {
      for (const item of list) {
        if (seedSet.has(item.stem)) continue
        const prev = map.get(item.stem)
        if (!prev) {
          map.set(item.stem, { ...item, hits: 1 })
        } else {
          prev.hits++
          prev.score = Math.min(99, Math.max(prev.score, item.score) + 6)
        }
      }
    }
    return Array.from(map.values()).map(({ stem, score, language }) => ({ stem, score, language }))
  }
  return {
    meaning: mergeList(clouds.map((c) => c.meaning)),
    sound: mergeList(clouds.map((c) => c.sound)),
    look: mergeList(clouds.map((c) => c.look)),
  }
}

export function rankSimilarWords(params: {
  seed: string
  seeds?: string[]
  axes: SimilarityAxis[]
  dictionaries: Map<string, string[]>
  allowedLanguages: Set<string> | null // null = all 78 languages
  remoteCloud?: RemoteCloud
  limit?: number
}): SimilarWordMatch[] {
  const seedList = Array.from(
    new Set(
      (params.seeds && params.seeds.length > 0 ? params.seeds : [params.seed])
        .map((s) => sanitizeStem(s))
        .filter((s) => s.length >= 2),
    ),
  ).slice(0, 4)
  const seed = seedList[0] ?? ''
  const seedSet = new Set(seedList)
  const axes = params.axes
  if (!seed || axes.length === 0) return []

  const wantLook = axes.includes('look')
  const wantSound = axes.includes('sound')
  const wantMeaning = axes.includes('meaning')
  const allowed = params.allowedLanguages
  const limit = params.limit ?? 180

  const bestLookAcrossSeeds = (cand: string): number => {
    let best = 0
    for (const s of seedList) {
      const sc = computeLookSimilarity(s, cand)
      if (sc > best) best = sc
    }
    return best
  }
  const bestSoundAcrossSeeds = (cand: string): number => {
    let best = 0
    for (const s of seedList) {
      const sc = computeSoundSimilarity(s, cand)
      if (sc > best) best = sc
    }
    return best
  }

  interface Acc {
    stem: string
    language?: string
    lookScore: number
    soundScore: number
    meaningScore: number
    isRealWord: boolean
  }

  const accMap = new Map<string, Acc>()
  const upsert = (
    stem: string,
    lang: string | undefined,
    patch: Partial<Pick<Acc, 'lookScore' | 'soundScore' | 'meaningScore'>>,
  ) => {
    if (!stem || seedSet.has(stem)) return
    if (allowed && lang && !allowed.has(lang)) return
    let entry = accMap.get(stem)
    if (!entry) {
      entry = {
        stem,
        language: lang,
        lookScore: 0,
        soundScore: 0,
        meaningScore: 0,
        isRealWord: true,
      }
      accMap.set(stem, entry)
    } else if (!entry.language && lang) {
      entry.language = lang
    }
    if (patch.lookScore && patch.lookScore > entry.lookScore) entry.lookScore = patch.lookScore
    if (patch.soundScore && patch.soundScore > entry.soundScore) entry.soundScore = patch.soundScore
    if (patch.meaningScore && patch.meaningScore > entry.meaningScore) {
      entry.meaningScore = patch.meaningScore
    }
  }

  // 1. Seed from Remote Cloud (Meaning + Datamuse Sound/Look)
  const cloud = params.remoteCloud
  if (cloud) {
    if (wantMeaning) {
      for (const m of cloud.meaning) {
        if (allowed && !allowed.has(m.language)) continue
        upsert(m.stem, m.language, { meaningScore: m.score })
      }
    }
    if (wantSound) {
      for (const s of cloud.sound) {
        if (allowed && !allowed.has(s.language)) continue
        upsert(s.stem, s.language, { soundScore: s.score })
      }
    }
    if (wantLook) {
      for (const l of cloud.look) {
        if (allowed && !allowed.has(l.language)) continue
        upsert(l.stem, l.language, { lookScore: l.score })
      }
    }
  }

  // 2. Scan Local Language Dictionaries for Look and/or Sound (fast 2-stage scan across all seeds)
  if (wantLook || wantSound) {
    const seedMeta = seedList.map((s) => {
      const bg = new Set<string>()
      for (let i = 0; i < s.length - 1; i++) bg.add(s.slice(i, i + 2))
      return {
        seed: s,
        phon: phoneticNormalize(s),
        end2: s.length >= 2 ? s.slice(-2) : '',
        bigrams: bg,
      }
    })

    for (const [langCode, words] of params.dictionaries.entries()) {
      if (allowed && !allowed.has(langCode)) continue
      for (let i = 0; i < words.length; i++) {
        const w = words[i]
        if (seedSet.has(w)) continue
        let preOk = false
        for (const sm of seedMeta) {
          if (passesFastPrefilter(sm.seed, sm.phon, sm.bigrams, sm.end2, w)) {
            preOk = true
            break
          }
        }
        if (!preOk) continue

        const look = wantLook ? bestLookAcrossSeeds(w) : 0
        const sound = wantSound ? bestSoundAcrossSeeds(w) : 0
        const passesLook = wantLook && look >= 56
        const passesSound = wantSound && sound >= 60
        if (!passesLook && !passesSound) continue

        upsert(w, langCode, { lookScore: look, soundScore: sound })
      }
    }
  }

  // 3. Cross-score EVERY collected candidate across all active axes so multi-axis hits shine!
  const scored: SimilarWordMatch[] = []
  for (const item of accMap.values()) {
    const look = wantLook ? Math.max(item.lookScore, bestLookAcrossSeeds(item.stem)) : 0
    const sound = wantSound ? Math.max(item.soundScore, bestSoundAcrossSeeds(item.stem)) : 0
    const meaning = wantMeaning ? item.meaningScore : 0

    const matchedAxes: SimilarityAxis[] = []
    if (wantLook && look >= 54) matchedAxes.push('look')
    if (wantSound && sound >= 58) matchedAxes.push('sound')
    if (wantMeaning && meaning >= 52) matchedAxes.push('meaning')
    if (matchedAxes.length === 0) continue

    // Compute weighted average across active axes + synergy boost when multiple axes hit!
    let sum = 0
    if (wantLook) sum += look
    if (wantSound) sum += sound
    if (wantMeaning) sum += meaning
    const avg = sum / axes.length

    // Also reward strong peak score on a single axis (e.g. a pure synonym like "bliss" when Look+Sound+Meaning are all on)
    const peak = Math.max(look, sound, meaning)
    const synergy = matchedAxes.length >= 3 ? 16 : matchedAxes.length === 2 ? 9 : 0
    const composite = Math.min(99, Math.round(avg * 0.62 + peak * 0.38 + synergy))

    scored.push({
      stem: item.stem,
      language: item.language,
      lookScore: look,
      soundScore: sound,
      meaningScore: meaning,
      compositeScore: composite,
      matchedAxes,
      isRealWord: item.isRealWord,
    })
  }

  // Sort by composite score descending
  scored.sort((a, b) => {
    if (b.matchedAxes.length !== a.matchedAxes.length) {
      // Multi-axis matches lead cleanly when user enabled multiple axes
      if (b.compositeScore >= a.compositeScore - 6 && a.compositeScore >= b.compositeScore - 6) {
        return b.matchedAxes.length - a.matchedAxes.length
      }
    }
    return b.compositeScore - a.compositeScore
  })

  // When combining Meaning + (Look or Sound), guarantee balanced representation from every active axis
  // so users see BOTH multi-axis cross-hits AND pure meaning / pure sound / pure look gems.
  if (axes.length >= 2 && scored.length > 20) {
    const finalList: SimilarWordMatch[] = []
    const added = new Set<string>()
    const pushItem = (m: SimilarWordMatch) => {
      if (added.has(m.stem) || finalList.length >= limit) return
      added.add(m.stem)
      finalList.push(m)
    }

    // First: top multi-axis hits (matching >= 2 axes)
    const multiHits = scored.filter((m) => m.matchedAxes.length >= 2)
    for (const m of multiHits.slice(0, Math.min(48, Math.floor(limit * 0.4)))) {
      pushItem(m)
    }

    // Interleave top items from each active axis so meaning/sound/look all stay richly represented
    const byAxis: SimilarWordMatch[][] = axes.map((axis) =>
      scored
        .filter((m) => m.matchedAxes.includes(axis))
        .slice()
        .sort((a, b) => {
          const scoreOf = (x: SimilarWordMatch) =>
            axis === 'look' ? x.lookScore : axis === 'sound' ? x.soundScore : x.meaningScore
          return scoreOf(b) - scoreOf(a)
        }),
    )

    const maxBucket = Math.max(...byAxis.map((b) => b.length))
    for (let i = 0; i < maxBucket && finalList.length < limit; i++) {
      for (const bucket of byAxis) {
        if (bucket[i]) pushItem(bucket[i])
      }
    }
    return finalList
  }

  return scored.slice(0, limit)
}

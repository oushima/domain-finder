import {
  hasAnyRules,
  isPronounceable,
  isVowel,
  matchesRules,
  sanitizeStem,
  type PatternRules,
} from './patterns'
import { getTldInfo } from './tlds'

export type VibeId =
  | 'any'
  | 'solar'
  | 'minimal'
  | 'tech'
  | 'nature'
  | 'craft'
  | 'playful'
  | 'japanese'
  | 'dutch'
  | 'blend'

export type ReasonCode =
  | 'ultra_short'
  | 'short'
  | 'single_word'
  | 'pronounceable'
  | 'premium_tld'
  | 'exact_match'
  | 'similar_tone'
  | 'visual_twin'
  | 'same_dna'
  | 'domain_hack'

export interface Candidate {
  stem: string
  isSingleWord: boolean
  isRealWord: boolean
  isExact: boolean
  relation: 'exact' | 'tone' | 'visual' | 'hack' | 'pattern' | 'dna'
  vibe: Exclude<VibeId, 'any'>
  dnaScore?: number
  matchHint?: string
}

interface LexiconEntry {
  word: string
  vibe: Exclude<VibeId, 'any'>
  isRealWord: boolean
}

const LEXICON: LexiconEntry[] = [
  // Solar & Warm
  ...[
    'solis',
    'amber',
    'ember',
    'lumen',
    'radiant',
    'zenith',
    'dawn',
    'halcyon',
    'ochre',
    'sienna',
    'corona',
    'solstice',
    'sunlit',
    'flare',
    'gleam',
    'glow',
    'hearth',
    'prism',
    'spark',
    'ray',
    'beacon',
    'aura',
    'saffron',
    'terracotta',
    'marigold',
    'topaz',
    'aurora',
    'vermilion',
    'cinder',
    'kindle',
    'bliss',
    'orion',
    'alder',
    'helios',
    'calor',
  ].map((word) => ({ word, vibe: 'solar' as const, isRealWord: true })),
  ...['solara', 'aurelia', 'solen', 'soris', 'halio'].map((word) => ({
    word,
    vibe: 'solar' as const,
    isRealWord: false,
  })),
  // Minimal & Crisp
  ...[
    'forma',
    'claro',
    'linea',
    'plain',
    'pure',
    'verso',
    'folio',
    'mono',
    'still',
    'slate',
    'albus',
    'breve',
    'clean',
    'crisp',
    'lucid',
    'poise',
    'serif',
    'frame',
    'grid',
    'ratio',
    'axis',
    'verge',
    'trace',
    'grain',
    'tone',
    'hue',
    'silo',
    'norm',
    'alto',
    'coda',
  ].map((word) => ({ word, vibe: 'minimal' as const, isRealWord: true })),
  ...['luma', 'kora', 'vera', 'modo', 'noma', 'fino'].map((word) => ({
    word,
    vibe: 'minimal' as const,
    isRealWord: false,
  })),
  // Technical & Fast
  ...[
    'kinetic',
    'pulse',
    'flux',
    'nova',
    'kestrel',
    'vector',
    'cipher',
    'orbit',
    'quanta',
    'vertex',
    'stratum',
    'relay',
    'kernel',
    'matrix',
    'syntax',
    'tensor',
    'signal',
    'meridian',
    'aphelion',
    'cobalt',
    'photon',
    'lattice',
    'nexus',
    'vortex',
    'helix',
    'arc',
    'drift',
    'shift',
    'glide',
    'zephyr',
    'axion',
    'polaris',
    'velox',
  ].map((word) => ({ word, vibe: 'tech' as const, isRealWord: true })),
  ...['kinetix', 'lumix', 'vexo', 'ryze', 'kairo', 'novum', 'trion'].map((word) => ({
    word,
    vibe: 'tech' as const,
    isRealWord: false,
  })),
  // Nature & Calm
  ...[
    'moss',
    'tide',
    'cove',
    'breeze',
    'grove',
    'mist',
    'fern',
    'vale',
    'fjord',
    'cedar',
    'willow',
    'birch',
    'dune',
    'harbor',
    'meadow',
    'brook',
    'glade',
    'pebble',
    'coral',
    'linden',
    'aspen',
    'lagoon',
    'canopy',
    'clover',
    'sage',
    'reed',
    'sable',
    'heath',
    'shore',
    'rivulet',
  ].map((word) => ({ word, vibe: 'nature' as const, isRealWord: true })),
  // Craft & Studio
  ...[
    'atelier',
    'loom',
    'kiln',
    'foundry',
    'mint',
    'press',
    'anvil',
    'chisel',
    'draft',
    'sketch',
    'guild',
    'studio',
    'craft',
    'forge',
    'lathe',
    'vellum',
    'canvas',
    'palette',
    'plinth',
    'marble',
    'patina',
    'etch',
    'bind',
    'weave',
    'carve',
    'fable',
    'motif',
    'emblem',
    'crest',
    'imprint',
  ].map((word) => ({ word, vibe: 'craft' as const, isRealWord: true })),
  // Playful & Bright
  ...[
    'pogo',
    'zest',
    'fizz',
    'mirth',
    'whim',
    'quirk',
    'pip',
    'boon',
    'jolly',
    'brio',
    'spry',
    'peppy',
    'snappy',
    'zing',
    'mojo',
    'plume',
    'sparkle',
    'doodle',
    'nudge',
    'tango',
    'tempo',
    'vibe',
    'ripple',
    'bloom',
    'bop',
    'lively',
    'sunny',
    'chirp',
    'zippy',
  ].map((word) => ({ word, vibe: 'playful' as const, isRealWord: true })),
  // Japanese Romaji (authentic real Japanese words)
  ...[
    'kanso',
    'sora',
    'hikari',
    'kumo',
    'kaze',
    'mori',
    'hoshi',
    'akari',
    'yume',
    'haru',
    'tsuki',
    'nami',
    'kaede',
    'mirai',
    'kibo',
    'taki',
    'enishi',
    'shizuku',
    'komorebi',
    'nori',
    'wabi',
    'sabi',
    'yori',
    'suki',
    'kai',
    'ren',
    'aoi',
    'hinata',
    'kohaku',
    'asahi',
    'kokoro',
    'sakura',
    'hotaru',
    'suisei',
    'nagisa',
    'minato',
    'tomo',
    'kuro',
    'shiro',
    'michi',
  ].map((word) => ({ word, vibe: 'japanese' as const, isRealWord: true })),
  // Dutch Words (authentic real Dutch words)
  ...[
    'licht',
    'zon',
    'gloed',
    'vonk',
    'helder',
    'puur',
    'rust',
    'wind',
    'golf',
    'duin',
    'veld',
    'bron',
    'kern',
    'vlucht',
    'glans',
    'spoor',
    'klank',
    'beeld',
    'vorm',
    'stijl',
    'kracht',
    'bloei',
    'zomer',
    'kust',
    'haven',
    'kader',
    'lijn',
    'werk',
    'ster',
    'droom',
    'straal',
    'bries',
    'vlam',
    'wolk',
    'rivier',
    'scherm',
    'punt',
    'knoop',
    'kompas',
    'noord',
  ].map((word) => ({ word, vibe: 'dutch' as const, isRealWord: true })),
  // Cross-language Combined Fusions (EN + NL + JA)
  ...[
    'solisora',
    'lumikaze',
    'zonlumen',
    'kansoflux',
    'glansnova',
    'miraveld',
    'hikariloom',
    'vonkora',
    'soralicht',
    'heldersol',
    'akarinova',
    'duinprism',
    'moriwave',
    'gloedlab',
    'kibocraft',
    'harupulse',
    'sterlumen',
    'namiforge',
    'bloeisora',
    'bronvelox',
    'tsukiforma',
    'kustaura',
    'yumespark',
    'spoorai',
  ].map((word) => ({ word, vibe: 'blend' as const, isRealWord: false })),
]

const REAL_WORD_SET = new Set(LEXICON.filter((e) => e.isRealWord).map((e) => e.word))

const VIBE_KEYWORDS: Record<Exclude<VibeId, 'any'>, string[]> = {
  solar: [
    'sun',
    'sol',
    'warm',
    'gold',
    'amber',
    'fire',
    'light',
    'bright',
    'glow',
    'dawn',
    'lum',
    'rad',
  ],
  minimal: [
    'clean',
    'pure',
    'simple',
    'min',
    'mono',
    'calm',
    'clear',
    'line',
    'grid',
    'zen',
    'plain',
  ],
  tech: [
    'fast',
    'ai',
    'dev',
    'code',
    'data',
    'net',
    'cloud',
    'sync',
    'flow',
    'app',
    'api',
    'byte',
    'quant',
  ],
  nature: [
    'leaf',
    'tree',
    'sea',
    'wave',
    'wind',
    'earth',
    'green',
    'water',
    'forest',
    'river',
    'sky',
    'eco',
  ],
  craft: [
    'art',
    'make',
    'build',
    'design',
    'studio',
    'work',
    'lab',
    'hand',
    'paper',
    'ink',
    'brand',
    'print',
  ],
  playful: [
    'fun',
    'pop',
    'joy',
    'play',
    'happy',
    'chat',
    'ping',
    'social',
    'spark',
    'fresh',
    'cool',
    'vibe',
  ],
  japanese: [
    'kanso',
    'sora',
    'mori',
    'kaze',
    'hikari',
    'yume',
    'jp',
    'japan',
    'tokyo',
    'zen',
    'mira',
    'nami',
  ],
  dutch: [
    'licht',
    'zon',
    'gloed',
    'vonk',
    'puur',
    'nl',
    'dutch',
    'helder',
    'glans',
    'vorm',
    'rust',
    'duin',
  ],
  blend: ['fusion', 'mix', 'blend', 'hybrid', 'cross', 'global', 'multi'],
}

const SOFT_SUFFIXES = ['a', 'o', 'i', 'is', 'ia', 'en', 'ly', 'fy', 'io', 'er', 'on', 'ix']
const COMPOUND_PREFIXES = ['get', 'use', 'try', 'go', 'hey', 'my', 'with']
const COMPOUND_SUFFIXES = ['hq', 'lab', 'labs', 'app', 'hub', 'kit', 'base', 'flow', 'works']

const SOFT_CONSONANTS = new Set(['s', 'l', 'm', 'n', 'r', 'v', 'h', 'w', 'f', 'z'])

function cvSkeleton(word: string): string {
  let out = ''
  for (let i = 0; i < word.length; i++) {
    const c = word[i]
    if (c < 'a' || c > 'z') continue
    out += isVowel(c) ? 'V' : 'C'
  }
  return out
}

function softRatio(word: string): number {
  let cons = 0
  let soft = 0
  for (const ch of word) {
    if (ch >= 'a' && ch <= 'z' && !isVowel(ch)) {
      cons++
      if (SOFT_CONSONANTS.has(ch)) soft++
    }
  }
  return cons === 0 ? 0.5 : soft / cons
}

/**
 * Computes Brand DNA similarity (0–100) between a seed query and a candidate stem:
 * - Syllable / CV skeleton rhythm
 * - Character length silhouette
 * - Soft vs crisp consonant texture
 * - Vowel & ending resonance
 */
export function dnaSimilarity(seed: string, cand: string): number {
  const a = sanitizeStem(seed)
  const b = sanitizeStem(cand)
  if (!a || !b || a === b) return a === b ? 100 : 0

  let score = 0

  // 1. Length silhouette closeness (up to 25 pts)
  const lenDiff = Math.abs(a.length - b.length)
  score += Math.max(0, 25 - lenDiff * 7)

  // 2. Vowel-Consonant cadence match (up to 30 pts)
  const skA = cvSkeleton(a)
  const skB = cvSkeleton(b)
  const maxLen = Math.max(skA.length, skB.length, 1)
  let matches = 0
  for (let i = 0; i < Math.min(skA.length, skB.length); i++) {
    if (skA[i] === skB[i]) matches++
  }
  score += Math.round((matches / maxLen) * 30)

  // 3. Phonetic texture (soft sibilant/liquid vs crisp plosive) (up to 20 pts)
  const texDiff = Math.abs(softRatio(a) - softRatio(b))
  score += Math.round((1 - texDiff) * 20)

  // 4. Shared letters / vowel harmony / opening-closing resonance (up to 25 pts)
  const setA = new Set(a)
  let shared = 0
  for (const ch of new Set(b)) {
    if (setA.has(ch)) shared++
  }
  score += Math.min(13, shared * 4)
  if (a[0] === b[0]) score += 6
  if (a[a.length - 1] === b[b.length - 1]) score += 6

  return Math.min(99, score)
}

export function inferVibe(query: string): Exclude<VibeId, 'any'> {
  const q = query.trim().toLowerCase()
  if (!q) return 'solar'
  const direct = LEXICON.find((e) => e.word === q)
  if (direct) return direct.vibe
  for (const [vibe, keys] of Object.entries(VIBE_KEYWORDS) as [
    Exclude<VibeId, 'any'>,
    string[],
  ][]) {
    if (keys.some((k) => q.includes(k))) return vibe
  }
  return 'solar'
}

function splitBulkInput(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function trimTrailingVowel(stem: string): string {
  if (stem.length <= 3) return stem
  return isVowel(stem[stem.length - 1]) ? stem.slice(0, -1) : stem
}

function visualTwins(base: string): string[] {
  if (base.length < 3) return []
  const swaps: Record<string, string[]> = {
    a: ['o', 'e', 'i'],
    e: ['a', 'i'],
    i: ['a', 'o', 'y'],
    o: ['a', 'u'],
    u: ['o', 'a'],
    c: ['k'],
    k: ['c'],
    s: ['z'],
  }
  const out: string[] = []
  for (let i = base.length - 1; i >= 1 && out.length < 6; i--) {
    const alts = swaps[base[i]]
    if (!alts) continue
    for (const alt of alts) {
      const cand = base.slice(0, i) + alt + base.slice(i + 1)
      if (cand !== base && isPronounceable(cand)) {
        out.push(cand)
        if (out.length >= 6) break
      }
    }
  }
  return out
}

function synthesizeFromRules(
  rules: PatternRules,
  needed: number,
  vibe: Exclude<VibeId, 'any'> = 'solar',
): string[] {
  if (needed <= 0) return []
  const onsets =
    vibe === 'japanese'
      ? [
          'ka',
          'ki',
          'ku',
          'ko',
          'sa',
          'shi',
          'su',
          'so',
          'ta',
          'to',
          'na',
          'no',
          'ha',
          'hi',
          'ma',
          'mi',
          'mo',
          'yu',
          'yo',
          'ra',
          'ri',
          'ru',
          'wa',
        ]
      : vibe === 'dutch'
        ? [
            'zon',
            'licht',
            'gl',
            'vl',
            'kr',
            'st',
            'br',
            'dr',
            'sp',
            'kl',
            'bl',
            'vr',
            'w',
            'z',
            'k',
            'l',
            'v',
            'h',
            'n',
          ]
        : [
            's',
            'l',
            'm',
            'n',
            'r',
            'v',
            'k',
            't',
            'c',
            'f',
            'h',
            'p',
            'b',
            'd',
            'z',
            'sol',
            'lum',
            'vel',
            'nor',
            'aur',
            'kor',
            'mir',
          ]
  const middles =
    vibe === 'japanese'
      ? [
          'ra',
          'ri',
          'ru',
          'ka',
          'ki',
          'ko',
          'mi',
          'mo',
          'na',
          'no',
          'sa',
          'so',
          'ta',
          'to',
          'ya',
          'yo',
          'wa',
        ]
      : vibe === 'dutch'
        ? ['oe', 'ie', 'ui', 'aa', 'ee', 'oo', 'a', 'e', 'i', 'o', 'u', 'el', 'er', 'en', 'or']
        : ['a', 'e', 'i', 'o', 'u', 'ar', 'el', 'or', 'an', 'in', 'ol', 'ra', 'la', 'ri', 'lo']
  const codas =
    vibe === 'japanese'
      ? ['', 'n', 'i', 'o', 'a', 'u', 'ka', 'ra', 'mi', 'ko', 'to', 'no']
      : vibe === 'dutch'
        ? ['', 'd', 't', 'n', 'r', 's', 'k', 'l', 'en', 'er', 'ing', 'st']
        : ['', 'a', 'o', 'i', 'n', 's', 'r', 'l', 'x', 'is', 'en', 'ia', 'ly', 'io']

  const prefix = rules.startsWith.trim().toLowerCase()
  const suffix = rules.endsWith.trim().toLowerCase()
  const contains =
    rules.contains
      .find((c) => c.trim().length > 0)
      ?.trim()
      .toLowerCase() ?? ''

  const starts = prefix ? [prefix] : onsets
  const ends = suffix ? [suffix] : codas
  const found: string[] = []
  const seen = new Set<string>()

  const tryWord = (w: string) => {
    if (found.length >= needed || seen.has(w)) return
    if (matchesRules(w, rules, true) && isPronounceable(w)) {
      seen.add(w)
      found.push(w)
    }
  }

  for (const a of starts) {
    for (const b of middles) {
      for (const c of ends) {
        if (contains) {
          tryWord(a + contains + c)
          tryWord(a + b + contains + c)
          tryWord(contains + b + c)
        }
        tryWord(a + b + c)
        if (found.length >= needed) return found.sort()
      }
    }
  }
  return found
}

export interface DomainHack {
  stem: string
  tld: string
  fullWord: string
}

const HACK_TLDS = [
  'studio',
  'design',
  'cloud',
  'page',
  'tech',
  'app',
  'dev',
  'com',
  'net',
  'org',
  'io',
  'ai',
  'co',
  'so',
  'sh',
  'me',
  'to',
  'nl',
  'jp',
  'uk',
  'de',
  'eu',
  'gg',
]

/**
 * Detects clever domain hacks where a query word naturally ends with a real TLD
 * (e.g. "studio" -> "stud.io", "kanso" -> "kan.so", "marco" -> "mar.co", "delish" -> "deli.sh").
 */
export function findDomainHacks(query: string): DomainHack[] {
  const stem = sanitizeStem(query)
  if (!stem || stem.length < 4 || stem.includes('-')) return []
  const hacks: DomainHack[] = []
  const seen = new Set<string>()
  for (const tld of HACK_TLDS) {
    if (stem.endsWith(tld) && stem.length - tld.length >= 2) {
      const left = stem.slice(0, stem.length - tld.length)
      const key = `${left}.${tld}`
      if (!seen.has(key)) {
        seen.add(key)
        hacks.push({ stem: left, tld, fullWord: stem })
      }
    }
  }
  return hacks.slice(0, 3)
}

export function generateCandidates(
  query: string,
  vibe: VibeId,
  rules: PatternRules,
  limit = 26,
): Candidate[] {
  const seen = new Set<string>()
  const out: Candidate[] = []

  const add = (cand: Candidate) => {
    if (out.length >= limit) return
    const stem = sanitizeStem(cand.stem)
    if (!stem || seen.has(stem)) return
    if (rules.realWordsOnly && !cand.isRealWord && !cand.isExact) return
    if (!matchesRules(stem, rules, cand.isSingleWord)) return
    seen.add(stem)
    out.push({ ...cand, stem })
  }

  const rawTokens = splitBulkInput(query)
  const primarySeed = rawTokens.length === 1 ? sanitizeStem(rawTokens[0]) : ''
  const resolvedVibe: Exclude<VibeId, 'any'> =
    vibe !== 'any' ? vibe : primarySeed ? inferVibe(primarySeed) : 'solar'

  // 1. Exact query or bulk tokens
  for (const tok of rawTokens) {
    const stem = sanitizeStem(tok)
    if (!stem) continue
    const isSingleWord = !stem.includes('-') && !tok.includes(' ')
    add({
      stem,
      isSingleWord,
      isRealWord: REAL_WORD_SET.has(stem) || isSingleWord,
      isExact: true,
      relation: 'exact',
      vibe: resolvedVibe,
    })
  }

  // 2. If DNA Match is active with a seed query, rank the entire real/brandable lexicon by Brand DNA similarity!
  if (primarySeed && rules.dnaMatch) {
    const dnaRanked = LEXICON.filter((e) => !rules.realWordsOnly || e.isRealWord)
      .map((entry) => ({
        entry,
        dna: dnaSimilarity(primarySeed, entry.word) + (entry.vibe === resolvedVibe ? 14 : 0),
      }))
      .filter((x) => x.dna >= 54)
      .sort((a, b) => b.dna - a.dna)

    for (const { entry, dna } of dnaRanked) {
      add({
        stem: entry.word,
        isSingleWord: entry.vibe !== 'blend',
        isRealWord: entry.isRealWord,
        isExact: false,
        relation: 'dna',
        vibe: entry.vibe,
        dnaScore: Math.min(99, dna),
        matchHint: primarySeed,
      })
    }
  }

  // 3. Single-query visual/phonetic morphs & compounds (skipped cleanly if Real Words Only is ON)
  if (primarySeed && !rules.realWordsOnly) {
    const root = trimTrailingVowel(primarySeed)
    for (const suf of SOFT_SUFFIXES) {
      const cand = root + suf
      if (cand !== primarySeed && cand.length >= 3 && cand.length <= 14) {
        add({
          stem: cand,
          isSingleWord: true,
          isRealWord: REAL_WORD_SET.has(cand),
          isExact: false,
          relation: 'visual',
          vibe: resolvedVibe,
          matchHint: primarySeed,
        })
      }
    }
    for (const twin of visualTwins(primarySeed)) {
      add({
        stem: twin,
        isSingleWord: !twin.includes('-'),
        isRealWord: REAL_WORD_SET.has(twin),
        isExact: false,
        relation: 'visual',
        vibe: resolvedVibe,
        matchHint: primarySeed,
      })
    }
    if (!rules.singleWordOnly) {
      for (const pre of COMPOUND_PREFIXES) {
        add({
          stem: pre + primarySeed,
          isSingleWord: false,
          isRealWord: false,
          isExact: false,
          relation: 'hack',
          vibe: resolvedVibe,
          matchHint: primarySeed,
        })
      }
      for (const suf of COMPOUND_SUFFIXES) {
        add({
          stem: primarySeed + suf,
          isSingleWord: false,
          isRealWord: false,
          isExact: false,
          relation: 'hack',
          vibe: resolvedVibe,
          matchHint: primarySeed,
        })
      }
    }
  }

  // 4. Lexicon matching chosen/inferred vibe first (sorted by DNA resonance when query exists!)
  const sortWithDna = (entries: LexiconEntry[]) => {
    if (!primarySeed) return entries
    return entries
      .slice()
      .sort((a, b) => dnaSimilarity(primarySeed, b.word) - dnaSimilarity(primarySeed, a.word))
  }

  if (resolvedVibe === 'blend') {
    const blendOrder = rules.realWordsOnly
      ? (['japanese', 'dutch', 'solar', 'minimal'] as const)
      : (['blend', 'japanese', 'dutch', 'solar', 'minimal'] as const)
    for (const v of blendOrder) {
      for (const entry of sortWithDna(LEXICON.filter((e) => e.vibe === v))) {
        const dna = primarySeed ? dnaSimilarity(primarySeed, entry.word) : 0
        add({
          stem: entry.word,
          isSingleWord: entry.vibe !== 'blend',
          isRealWord: entry.isRealWord,
          isExact: false,
          relation: dna >= 72 ? 'dna' : rawTokens.length === 0 ? 'pattern' : 'tone',
          vibe: entry.vibe,
          dnaScore: dna,
        })
      }
    }
  } else {
    for (const entry of sortWithDna(LEXICON.filter((e) => e.vibe === resolvedVibe))) {
      const dna = primarySeed ? dnaSimilarity(primarySeed, entry.word) : 0
      add({
        stem: entry.word,
        isSingleWord: true,
        isRealWord: entry.isRealWord,
        isExact: false,
        relation: dna >= 72 ? 'dna' : rawTokens.length === 0 ? 'pattern' : 'tone',
        vibe: entry.vibe,
        dnaScore: dna,
      })
    }
  }

  for (const entry of sortWithDna(LEXICON.filter((e) => e.vibe !== resolvedVibe))) {
    const dna = primarySeed ? dnaSimilarity(primarySeed, entry.word) : 0
    add({
      stem: entry.word,
      isSingleWord: entry.vibe !== 'blend',
      isRealWord: entry.isRealWord,
      isExact: false,
      relation: dna >= 74 ? 'dna' : rawTokens.length === 0 ? 'pattern' : 'tone',
      vibe: entry.vibe,
      dnaScore: dna,
    })
  }

  // 5. Synthetic pronounceable generator (strictly skipped if Real Words Only is ON!)
  if (
    !rules.realWordsOnly &&
    out.length < limit &&
    (hasAnyRules(rules) || resolvedVibe === 'japanese' || resolvedVibe === 'dutch')
  ) {
    for (const synth of synthesizeFromRules(rules, limit - out.length, resolvedVibe)) {
      add({
        stem: synth,
        isSingleWord: true,
        isRealWord: false,
        isExact: false,
        relation: 'pattern',
        vibe: resolvedVibe,
      })
    }
  }

  return out
}

export function scoreCandidate(
  cand: Candidate,
  tld: string,
  query: string,
): { score: number; reasons: ReasonCode[] } {
  let score = 42
  const reasons: ReasonCode[] = []
  const len = cand.stem.length

  if (len >= 3 && len <= 5) {
    score += 22
    reasons.push('ultra_short')
  } else if (len >= 6 && len <= 8) {
    score += 16
    reasons.push('short')
  } else if (len >= 9 && len <= 11) {
    score += 8
  } else {
    score -= Math.min(18, Math.max(0, len - 11) * 2)
  }

  if (cand.isSingleWord) {
    score += 12
    reasons.push('single_word')
  }

  if (isPronounceable(cand.stem) && !cand.stem.includes('-')) {
    score += 10
    reasons.push('pronounceable')
  }

  if (cand.isExact) {
    score += 16
    reasons.push('exact_match')
  } else if (cand.relation === 'dna') {
    score += 13
    reasons.push('same_dna')
  } else if (cand.relation === 'tone') {
    score += 8
    reasons.push('similar_tone')
  } else if (cand.relation === 'visual') {
    score += 7
    reasons.push('visual_twin')
  }

  const info = getTldInfo(tld)
  score += Math.floor(info.prestigeWeight / 2)
  if (info.prestigeWeight >= 20) reasons.push('premium_tld')

  const q = sanitizeStem(query)
  if (q && !cand.isExact && cand.stem.startsWith(q.slice(0, Math.min(3, q.length)))) {
    score += 4
  }

  return {
    score: Math.max(15, Math.min(99, score)),
    reasons: reasons.slice(0, 3),
  }
}

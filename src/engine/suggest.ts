import {
  isPronounceable,
  isVowel,
  matchesRules,
  resolveWordOrigin,
  sanitizeStem,
  type PatternRules,
} from './patterns'
import { getTldInfo } from './tlds'
import { getLanguageProfile, WORLD_LANGUAGES, type LanguageProfile } from '../lib/languages'
import { getCachedDictionary, isLoadedDictionaryWord } from '../lib/dictionaries'
import type { SimilarityAxis, SimilarWordMatch } from '../lib/similarity'

export type StyleTone = 'solar' | 'minimal' | 'tech' | 'nature' | 'craft' | 'playful'

export type VibeId = 'any' | StyleTone

export type ReasonCode =
  | 'ultra_short'
  | 'short'
  | 'single_word'
  | 'pronounceable'
  | 'premium_tld'
  | 'exact_match'
  | 'similar_tone'
  | 'similar_look'
  | 'similar_sound'
  | 'similar_meaning'
  | 'visual_twin'
  | 'same_dna'
  | 'domain_hack'

export interface Candidate {
  stem: string
  isSingleWord: boolean
  isRealWord: boolean
  isExact: boolean
  relation: 'exact' | 'tone' | 'visual' | 'hack' | 'pattern' | 'dna'
  vibe: StyleTone
  dnaScore?: number
  matchHint?: string
  language?: string
  similarityAxes?: SimilarityAxis[]
}

export interface GenerateOptions {
  tones?: StyleTone[]
  languages?: string[]
  wave?: number
  seedOffset?: number
  excludeStems?: Set<string>
  preferComAvailable?: boolean
  extraDictionaries?: Map<string, string[]>
  similarMatches?: SimilarWordMatch[]
}

interface LexiconEntry {
  word: string
  vibe: StyleTone
  isRealWord: boolean
}

const LEXICON: LexiconEntry[] = [
  // Solar & Warm
  ...[
    'amber',
    'ember',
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
    'sunward',
    'burnish',
    'glimmer',
    'aureole',
    'daybreak',
    'sunbeam',
    'lumen',
    'apricity',
    'solarium',
    'penumbra',
    'vesperal',
    'alpenglow',
    'sunburst',
    'helical',
    'luminous',
    'radiance',
    'emberlit',
    'tincture',
    'carillon',
    'nocturne',
    'verdigris',
    'alabaster',
    'gossamer',
    'filigree',
    'tessera',
    'pavilion',
    'nautilus',
    'obelisk',
    'madrigal',
    'tapestry',
    'petrichor',
    'vellichor',
    'ephemera',
    'syzygy',
    'azimuth',
    'apogee',
    'perigee',
    'equinox',
    'cadence',
    'halftone',
    'cairn',
    'labyrinth',
    'veranda',
    'pastoral',
    'diadem',
    'galleon',
    'seraphim',
  ].map((word) => ({ word, vibe: 'solar' as const, isRealWord: true })),
  ...['aurelia', 'heliora', 'calorix', 'halio', 'lumetra', 'amberis'].map((word) => ({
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
    'quietude',
    'paring',
    'pellucid',
    'limpid',
    'uncluttered',
  ].map((word) => ({ word, vibe: 'minimal' as const, isRealWord: true })),
  ...[
    'luma',
    'kora',
    'vera',
    'modo',
    'noma',
    'fino',
    'clarevo',
    'monetra',
    'verluma',
    'lineva',
  ].map((word) => ({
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
    'parallax',
    'perihelion',
    'tachyon',
    'isobar',
    'fulcrum',
  ].map((word) => ({ word, vibe: 'tech' as const, isRealWord: true })),
  ...[
    'kinetix',
    'lumix',
    'vexo',
    'ryze',
    'kairo',
    'novum',
    'trion',
    'veloria',
    'kestrix',
    'vectra',
  ].map((word) => ({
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
    'bramble',
    'thistle',
    'estuary',
    'headland',
    'windward',
  ].map((word) => ({ word, vibe: 'nature' as const, isRealWord: true })),
  ...['sylvara', 'verdela', 'brivella', 'fjordis', 'cedaria', 'thistla'].map((word) => ({
    word,
    vibe: 'nature' as const,
    isRealWord: false,
  })),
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
    'chamfer',
    'dovetail',
    'kerning',
    'letterpress',
    'burnisher',
  ].map((word) => ({ word, vibe: 'craft' as const, isRealWord: true })),
  ...['ateliara', 'velluma', 'patinex', 'forgelia', 'kestrelia', 'plinthia'].map((word) => ({
    word,
    vibe: 'craft' as const,
    isRealWord: false,
  })),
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
    'whimsy',
    'banter',
    'jubilant',
    'frolic',
  ].map((word) => ({ word, vibe: 'playful' as const, isRealWord: true })),
  ...['zestora', 'brioza', 'mirthia', 'whimora', 'zinglo', 'pippio'].map((word) => ({
    word,
    vibe: 'playful' as const,
    isRealWord: false,
  })),
]

const ALL_LANGUAGE_ROOTS = new Set<string>(
  WORLD_LANGUAGES.flatMap((lang) => lang.roots.map((r) => sanitizeStem(r)).filter(Boolean)),
)

const REAL_WORD_SET = new Set<string>([
  ...LEXICON.filter((e) => e.isRealWord).map((e) => e.word),
  ...ALL_LANGUAGE_ROOTS,
])

const VIBE_KEYWORDS: Record<StyleTone, string[]> = {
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
}

const SOFT_SUFFIXES = ['a', 'o', 'i', 'is', 'ia', 'en', 'ly', 'fy', 'io', 'er', 'on', 'ix']
const BRANDABLE_ENDINGS = [
  'aris',
  'etra',
  'oria',
  'elio',
  'ova',
  'ara',
  'ino',
  'ura',
  'ixo',
  'evo',
  'alo',
  'umi',
  'eko',
  'lyn',
  'iva',
  'ano',
  'ora',
  'exa',
  'osa',
  'ena',
  'ira',
  'ulo',
  'axi',
  'oni',
]
const COMPOUND_PREFIXES = ['get', 'use', 'try', 'go', 'hey', 'my', 'with', 'open', 'pure']
const COMPOUND_SUFFIXES = [
  'hq',
  'lab',
  'labs',
  'app',
  'hub',
  'kit',
  'base',
  'flow',
  'works',
  'grid',
  'craft',
  'forge',
  'loom',
  'pulse',
  'dock',
  'mint',
  'field',
  'path',
]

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
 * Computes Brand DNA similarity (0–100) between a seed query and a candidate stem.
 */
export function dnaSimilarity(seed: string, cand: string): number {
  const a = sanitizeStem(seed)
  const b = sanitizeStem(cand)
  if (!a || !b || a === b) return a === b ? 100 : 0

  let score = 0

  const lenDiff = Math.abs(a.length - b.length)
  score += Math.max(0, 25 - lenDiff * 7)

  const skA = cvSkeleton(a)
  const skB = cvSkeleton(b)
  const maxLen = Math.max(skA.length, skB.length, 1)
  let matches = 0
  for (let i = 0; i < Math.min(skA.length, skB.length); i++) {
    if (skA[i] === skB[i]) matches++
  }
  score += Math.round((matches / maxLen) * 30)

  const texDiff = Math.abs(softRatio(a) - softRatio(b))
  score += Math.round((1 - texDiff) * 20)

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

export function inferVibe(query: string): StyleTone {
  const q = query.trim().toLowerCase()
  if (!q) return 'solar'
  const direct = LEXICON.find((e) => e.word === q)
  if (direct) return direct.vibe
  for (const [vibe, keys] of Object.entries(VIBE_KEYWORDS) as [StyleTone, string[]][]) {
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

function rotateArray<T>(arr: readonly T[], offset: number): T[] {
  if (arr.length <= 1) return [...arr]
  const k = ((offset % arr.length) + arr.length) % arr.length
  return [...arr.slice(k), ...arr.slice(0, k)]
}

/**
 * Generates sleek, pronounceable 6–10 char coined single-word brandables
 * from language roots & phonotactics with high real-world .com availability.
 */
function synthesizeBrandables(
  rules: PatternRules,
  needed: number,
  profiles: LanguageProfile[],
  seedRoots: string[],
  wave: number,
  excludeStems?: Set<string>,
): string[] {
  if (needed <= 0) return []
  const prefix = rules.startsWith.trim().toLowerCase()
  const suffix = rules.endsWith.trim().toLowerCase()
  const contains =
    rules.contains
      .find((c) => c.trim().length > 0)
      ?.trim()
      .toLowerCase() ?? ''

  const found: string[] = []
  const seen = new Set<string>(excludeStems)
  const prefixCounts = new Map<string, number>()
  // Enforce strong prefix diversity unless the user explicitly locked a prefix rule
  const maxPerPrefix =
    prefix.length >= 2
      ? Math.max(6, Math.ceil(needed / 6))
      : Math.max(1, Math.min(2, Math.ceil(needed / 70)))

  const tryWord = (raw: string) => {
    if (found.length >= needed) return
    const w = sanitizeStem(raw)
    if (!w || w.length < 5 || w.length > 12 || seen.has(w)) return
    if (/(.)\1\1/.test(w)) return
    const p3 = w.slice(0, 3)
    if ((prefixCounts.get(p3) ?? 0) >= maxPerPrefix) return
    if (matchesRules(w, rules, true) && isPronounceable(w)) {
      seen.add(w)
      prefixCounts.set(p3, (prefixCounts.get(p3) ?? 0) + 1)
      found.push(w)
    }
  }

  // Prepare interleaved pools across all 3 synthesis strategies so no single root ever dominates
  const rotRoots = rotateArray(seedRoots, wave * 7)
  const rotEndings = rotateArray(BRANDABLE_ENDINGS, wave * 5)
  const mergedOnsets = rotateArray(Array.from(new Set(profiles.flatMap((p) => p.onsets))), wave * 5)
  const mergedNuclei = rotateArray(Array.from(new Set(profiles.flatMap((p) => p.nuclei))), wave * 3)
  const mergedCodas = rotateArray(Array.from(new Set(profiles.flatMap((p) => p.codas))), wave * 7)
  const starts = prefix ? [prefix] : mergedOnsets
  const ends = suffix ? [suffix] : mergedCodas

  const rootTarget = Math.ceil(needed * 0.5)
  const portTarget = profiles.length >= 2 ? Math.ceil(needed * 0.25) : 0

  // Strategy 1: Outer loop over endings, inner loop over DISTINCT roots (1 per root!)
  for (let j = 0; j < rotEndings.length && found.length < rootTarget; j++) {
    for (let i = 0; i < rotRoots.length && found.length < rootTarget; i++) {
      const root = sanitizeStem(rotRoots[(i + j * 3) % rotRoots.length])
      if (root.length < 3) continue
      const base = trimTrailingVowel(root.slice(0, Math.min(root.length, 5)))
      const end = rotEndings[(i + j + wave) % rotEndings.length]
      if (prefix && !base.startsWith(prefix)) {
        tryWord(prefix + base.slice(0, 3) + end)
      } else if (suffix && !end.endsWith(suffix)) {
        tryWord(base + end.slice(0, 2) + suffix)
      } else {
        tryWord(base + end)
      }
      if (contains) {
        tryWord(base.slice(0, 3) + contains + end.slice(0, 3))
      }
    }
  }

  // Strategy 2: Cross-language & multi-profile portmanteau fusions (1 per distinct root pair)
  if (profiles.length >= 2 && found.length < rootTarget + portTarget) {
    const target = Math.min(needed, rootTarget + portTarget)
    const pA = profiles[wave % profiles.length]
    const pB = profiles[(wave + 1) % profiles.length]
    const rootsA = rotateArray(pA.roots, wave * 3)
    const rootsB = rotateArray(pB.roots, wave * 5)
    for (let j = 0; j < Math.min(rootsB.length, 10) && found.length < target; j++) {
      for (let i = 0; i < Math.min(rootsA.length, 14) && found.length < target; i++) {
        const a = sanitizeStem(rootsA[i])
        const b = sanitizeStem(rootsB[(i + j + wave) % rootsB.length])
        if (a.length < 3 || b.length < 3) continue
        const left = trimTrailingVowel(a.slice(0, Math.min(4, a.length)))
        const right = b.slice(Math.max(0, b.length - 4))
        tryWord(left + right)
      }
    }
  }

  // Strategy 3: Authentic phonotactic syllable synthesis (outer loop rotates onsets for full alphabet spread)
  for (let round = 0; round < 6 && found.length < needed; round++) {
    for (let aIdx = 0; aIdx < starts.length && found.length < needed; aIdx++) {
      const a = starts[(aIdx + round * 3) % starts.length]
      const b = mergedNuclei[(aIdx + round * 5 + wave) % mergedNuclei.length]
      const midCons = mergedOnsets[(aIdx * 3 + round * 2 + wave + 2) % mergedOnsets.length]
      const c = ends[(aIdx * 2 + round * 3 + wave) % ends.length]
      if (contains) {
        tryWord(a + contains + c)
        tryWord(a + b + contains + c)
        tryWord(contains + b + c)
      }
      if (wave >= 1 || round % 2 === 0) {
        tryWord(a + b + midCons + c)
      }
      tryWord(a + b + c)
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
 * (e.g. "studio" -> "stud.io", "kanso" -> "kan.so", "marco" -> "mar.co").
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
  options: GenerateOptions = {},
): Candidate[] {
  const wave = options.wave ?? 0
  const seedOffset = options.seedOffset ?? 0
  const step = wave + seedOffset
  const excludeStems = options.excludeStems
  const preferComAvailable = options.preferComAvailable ?? false
  const seen = new Set<string>(excludeStems)
  const out: Candidate[] = []

  const activeTones: StyleTone[] =
    options.tones && options.tones.length > 0 ? options.tones : vibe !== 'any' ? [vibe] : []

  const activeLanguageCodes = (options.languages ?? []).filter((code) =>
    Boolean(getLanguageProfile(code)),
  )
  const activeLanguageProfiles: LanguageProfile[] =
    activeLanguageCodes.length > 0
      ? activeLanguageCodes
          .map((code) => getLanguageProfile(code))
          .filter((p): p is LanguageProfile => Boolean(p))
      : rotateArray(
          [
            WORLD_LANGUAGES[0], // en
            WORLD_LANGUAGES[10], // sv
            WORLD_LANGUAGES[3], // fr
            WORLD_LANGUAGES[6], // it
            WORLD_LANGUAGES[15], // el
            WORLD_LANGUAGES[16], // la
            WORLD_LANGUAGES[2], // ja
            WORLD_LANGUAGES[13], // fi
          ],
          seedOffset,
        )

  const wordOrigin = resolveWordOrigin(rules)
  const dictionaryOnly = wordOrigin === 'dictionary'
  const inventedOnly = wordOrigin === 'invented'

  const add = (cand: Candidate) => {
    if (out.length >= limit) return
    const stem = sanitizeStem(cand.stem)
    if (!stem || seen.has(stem)) return
    if (dictionaryOnly && !cand.isRealWord && !cand.isExact) return
    if (inventedOnly && cand.isRealWord && !cand.isExact) return
    if (!matchesRules(stem, rules, cand.isSingleWord)) return
    seen.add(stem)
    out.push({ ...cand, stem })
  }

  const rawTokens = splitBulkInput(query)
  const primarySeed = rawTokens.length === 1 ? sanitizeStem(rawTokens[0]) : ''
  const resolvedVibe: StyleTone = activeTones[0] ?? (primarySeed ? inferVibe(primarySeed) : 'solar')

  // 1. Exact query or bulk tokens (Wave 0 only)
  if (wave === 0) {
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
  }

  // 1b. Dedicated Look / Sound / Meaning similarity matches (single or multi-seed)
  if (
    rawTokens.length > 0 &&
    options.similarMatches &&
    options.similarMatches.length > 0 &&
    !inventedOnly
  ) {
    const simPool =
      wave === 0 ? options.similarMatches : rotateArray(options.similarMatches, wave * 29)
    const hintSeed = primarySeed || sanitizeStem(rawTokens[0])
    for (const m of simPool) {
      if (out.length >= limit) break
      const primaryRel = m.matchedAxes.includes('meaning')
        ? 'tone'
        : m.matchedAxes.includes('sound')
          ? 'dna'
          : 'visual'
      add({
        stem: m.stem,
        isSingleWord: true,
        isRealWord: m.isRealWord,
        isExact: false,
        relation: primaryRel,
        vibe: resolvedVibe,
        dnaScore: m.compositeScore,
        matchHint: hintSeed,
        language: m.language,
        similarityAxes: m.matchedAxes,
      })
    }
  }

  // 2. If DNA Match is active with a seed query, rank lexicon + selected language roots by DNA
  if (primarySeed && rules.dnaMatch && wave === 0 && !inventedOnly) {
    const pool = [
      ...LEXICON.filter((e) => !dictionaryOnly || e.isRealWord),
      ...activeLanguageProfiles.flatMap((p) =>
        p.roots.map((word) => ({ word: sanitizeStem(word), vibe: resolvedVibe, isRealWord: true })),
      ),
    ]
    const dnaRanked = pool
      .map((entry) => ({
        entry,
        dna: dnaSimilarity(primarySeed, entry.word) + (entry.vibe === resolvedVibe ? 12 : 0),
      }))
      .filter((x) => x.dna >= 54)
      .sort((a, b) => b.dna - a.dna)

    for (const { entry, dna } of dnaRanked) {
      add({
        stem: entry.word,
        isSingleWord: true,
        isRealWord: entry.isRealWord,
        isExact: false,
        relation: 'dna',
        vibe: entry.vibe,
        dnaScore: Math.min(99, dna),
        matchHint: primarySeed,
      })
    }
  }

  // 3. Single-query visual/phonetic morphs, coined extensions & compounds
  if (primarySeed && !dictionaryOnly) {
    const root = trimTrailingVowel(primarySeed)
    if (wave === 0) {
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
    }
    // High-availability .com brandable extensions of the user's seed
    const rotEndings = rotateArray(BRANDABLE_ENDINGS, wave * 6)
    for (const end of rotEndings.slice(0, 8)) {
      const cand = root + end
      if (cand !== primarySeed && cand.length >= 5 && cand.length <= 14) {
        add({
          stem: cand,
          isSingleWord: true,
          isRealWord: false,
          isExact: false,
          relation: 'visual',
          vibe: resolvedVibe,
          matchHint: primarySeed,
        })
      }
    }
    if (!rules.singleWordOnly) {
      const rotPref = rotateArray(COMPOUND_PREFIXES, wave * 3)
      const rotSuf = rotateArray(COMPOUND_SUFFIXES, wave * 5)
      for (const suf of rotSuf.slice(0, 6)) {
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
      for (const pre of rotPref.slice(0, 4)) {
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
    }
  }

  // Collect full dictionary words from explicitly selected languages (interleaved across all selected languages)
  const getFullDict = (code: string, fallback: string[]): string[] =>
    options.extraDictionaries?.get(code) ?? getCachedDictionary(code) ?? fallback

  const selectedLangRoots: string[] = []
  if (activeLanguageCodes.length > 0) {
    const dicts = activeLanguageProfiles.map((p) => getFullDict(p.code, p.roots))
    const maxLen = Math.max(...dicts.map((d) => d.length))
    const stride = step > 0 && maxLen > 300 ? (step * 53) % Math.max(1, maxLen - 200) : 0
    for (let i = 0; i < maxLen; i++) {
      const idx = (i + stride) % maxLen
      for (const dict of dicts) {
        const w = dict[idx]
        if (w) selectedLangRoots.push(w)
      }
    }
  }

  // Also keep full loaded English dictionary ready when Auto language is active
  const autoFullEnglish = activeLanguageCodes.length === 0 ? getFullDict('en', []) : []

  // Collect style lexicon entries matching selected tones (interleaved across all 6 tones when Auto!)
  const toneEntries: LexiconEntry[] = (() => {
    if (activeTones.length > 0) {
      return LEXICON.filter((e) => activeTones.includes(e.vibe))
    }
    const buckets: StyleTone[] = ['minimal', 'tech', 'nature', 'craft', 'playful', 'solar']
    const grouped = buckets.map((b) => LEXICON.filter((e) => e.vibe === b))
    const interleaved: LexiconEntry[] = []
    const maxLen = Math.max(...grouped.map((g) => g.length))
    for (let i = 0; i < maxLen; i++) {
      for (const g of grouped) {
        if (g[i]) interleaved.push(g[i])
      }
    }
    return interleaved
  })()

  const sortWithDna = <T extends { word: string }>(entries: T[]): T[] => {
    if (!primarySeed) return rotateArray(entries, step * 9)
    return entries
      .slice()
      .sort((a, b) => dnaSimilarity(primarySeed, b.word) - dnaSimilarity(primarySeed, a.word))
  }

  // 4. For .com / saturated TLD discovery (or waves >= 1), prioritize a balanced mix of
  // real roots + coined high-availability brandables + modern compounds so .com searches
  // ALWAYS surface real available domains instead of 22 taken 4-letter dictionary words!
  const seedPool = [
    ...(primarySeed ? [primarySeed] : []),
    ...(options.similarMatches ? options.similarMatches.slice(0, 60).map((m) => m.stem) : []),
    ...selectedLangRoots.slice(0, 180),
    ...toneEntries.map((e) => e.word),
  ]

  const realQuota = dictionaryOnly
    ? limit
    : inventedOnly
      ? 0
      : rules.singleWordOnly
        ? wave === 0
          ? Math.floor(limit * 0.72)
          : Math.floor(limit * 0.45)
        : preferComAvailable
          ? wave === 0
            ? Math.floor(limit * 0.55)
            : Math.floor(limit * 0.3)
          : wave === 0
            ? Math.floor(limit * 0.68)
            : Math.floor(limit * 0.4)

  // 4a. Selected world languages' FULL real dictionaries FIRST (4,000–10,000 words per language!)
  if (!inventedOnly && selectedLangRoots.length > 0) {
    if (primarySeed) {
      // Score matches quickly when a seed word is given (scan up to 2,500 entries for fast DNA ranking)
      const ranked = selectedLangRoots
        .slice(0, 2500)
        .filter((w) => matchesRules(w, rules, true))
        .map((word) => ({ word, dna: dnaSimilarity(primarySeed, word) }))
        .sort((a, b) => b.dna - a.dna)
      for (const { word, dna } of ranked) {
        if (out.length >= realQuota) break
        add({
          stem: word,
          isSingleWord: true,
          isRealWord: true,
          isExact: false,
          relation: dna >= 72 ? 'dna' : 'tone',
          vibe: resolvedVibe,
          dnaScore: dna,
        })
      }
    } else {
      for (const word of selectedLangRoots) {
        if (out.length >= realQuota) break
        add({
          stem: word,
          isSingleWord: true,
          isRealWord: true,
          isExact: false,
          relation: 'pattern',
          vibe: resolvedVibe,
        })
      }
    }
  }

  // 4b. Authentic real dictionary words from style lexicon FIRST (never coined words before real words)
  if (!inventedOnly) {
    const realToneEntries = toneEntries.filter((e) => e.isRealWord)
    for (const entry of sortWithDna(realToneEntries)) {
      if (out.length >= realQuota) break
      const dna = primarySeed ? dnaSimilarity(primarySeed, entry.word) : 0
      add({
        stem: entry.word,
        isSingleWord: true,
        isRealWord: true,
        isExact: false,
        relation: dna >= 72 ? 'dna' : rawTokens.length === 0 ? 'pattern' : 'tone',
        vibe: entry.vibe,
        dnaScore: dna,
      })
    }
  }

  // 4c. Pull from the full 10,000-word English dictionary (when Auto) + deeper world roots
  if (!inventedOnly && out.length < realQuota) {
    if (autoFullEnglish.length > 0) {
      const startAt =
        step > 0 && autoFullEnglish.length > 400
          ? (step * 71) % Math.max(1, autoFullEnglish.length - 250)
          : 0
      for (let i = 0; i < autoFullEnglish.length && out.length < realQuota; i++) {
        const word = autoFullEnglish[(i + startAt) % autoFullEnglish.length]
        add({
          stem: word,
          isSingleWord: true,
          isRealWord: true,
          isExact: false,
          relation: rawTokens.length === 0 ? 'pattern' : 'tone',
          vibe: resolvedVibe,
        })
      }
    }
    if (
      (dictionaryOnly || (rules.singleWordOnly && activeLanguageCodes.length === 0)) &&
      out.length < realQuota
    ) {
      const allReal = rotateArray(
        WORLD_LANGUAGES.flatMap((lang) => lang.roots.map((r) => sanitizeStem(r)).filter(Boolean)),
        step * 17,
      )
      for (const word of allReal) {
        if (out.length >= (dictionaryOnly ? limit : realQuota)) break
        add({
          stem: word,
          isSingleWord: true,
          isRealWord: true,
          isExact: false,
          relation: rawTokens.length === 0 ? 'pattern' : 'tone',
          vibe: resolvedVibe,
        })
      }
    }
  }

  // 5. Coined single-word brandables & cross-language blends (skipped if Dictionary Only)
  if (!dictionaryOnly && out.length < limit) {
    if (inventedOnly) {
      const coinedEntries = toneEntries.filter((e) => !e.isRealWord)
      for (const entry of sortWithDna(coinedEntries)) {
        if (out.length >= Math.floor(limit * 0.2)) break
        add({
          stem: entry.word,
          isSingleWord: true,
          isRealWord: false,
          isExact: false,
          relation: rawTokens.length === 0 ? 'pattern' : 'tone',
          vibe: entry.vibe,
        })
      }
    }
    const compoundReserve =
      !rules.singleWordOnly && preferComAvailable ? Math.floor((limit - out.length) * 0.35) : 0
    const brandableTarget = Math.max(4, limit - out.length - compoundReserve)
    const coined = synthesizeBrandables(
      rules,
      brandableTarget,
      activeLanguageProfiles,
      seedPool,
      step,
      seen,
    )
    for (const stem of coined) {
      add({
        stem,
        isSingleWord: true,
        isRealWord: REAL_WORD_SET.has(stem) || isLoadedDictionaryWord(stem),
        isExact: false,
        relation: rawTokens.length === 0 ? 'pattern' : 'tone',
        vibe: resolvedVibe,
      })
    }

    // 6. Clean two-part brandable compounds when Single words is OFF (very high .com availability!)
    if (!rules.singleWordOnly && out.length < limit) {
      const rotRoots = rotateArray(seedPool, step * 5 + 3)
      const rotSufs = rotateArray(COMPOUND_SUFFIXES, step * 4)
      const rotPres = rotateArray(COMPOUND_PREFIXES, step * 3)
      for (let i = 0; i < rotRoots.length && out.length < limit; i++) {
        const r = sanitizeStem(rotRoots[i])
        if (r.length < 3 || r.length > 7) continue
        add({
          stem: r + rotSufs[(i + step) % rotSufs.length],
          isSingleWord: false,
          isRealWord: false,
          isExact: false,
          relation: 'hack',
          vibe: resolvedVibe,
        })
        if (out.length < limit && i % 2 === 1) {
          add({
            stem: rotPres[(i + step) % rotPres.length] + r,
            isSingleWord: false,
            isRealWord: false,
            isExact: false,
            relation: 'hack',
            vibe: resolvedVibe,
          })
        }
      }
    }
  }

  return out
}

export function scoreCandidate(
  cand: Candidate,
  tld: string,
  query: string,
): { score: number; reasons: ReasonCode[] } {
  let score = 30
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
    score += 10
    reasons.push('single_word')
  }

  // Real dictionary words always outrank coined single words of the same length
  if (cand.isRealWord) {
    score += 10
  }

  if (isPronounceable(cand.stem) && !cand.stem.includes('-')) {
    score += 10
    reasons.push('pronounceable')
  }

  if (cand.isExact) {
    score += 16
    reasons.unshift('exact_match')
  } else if (cand.similarityAxes && cand.similarityAxes.length > 0) {
    // Put Look / Sound / Meaning reasons first so users immediately see why each match surfaced
    const simBonus = Math.min(
      20,
      Math.round((cand.dnaScore ?? 70) / 5) + (cand.similarityAxes.length - 1) * 4,
    )
    score += simBonus
    const simReasons: ReasonCode[] = []
    if (cand.similarityAxes.includes('meaning')) simReasons.push('similar_meaning')
    if (cand.similarityAxes.includes('sound')) simReasons.push('similar_sound')
    if (cand.similarityAxes.includes('look')) simReasons.push('similar_look')
    reasons.unshift(...simReasons)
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

export interface PositionRule {
  id: string
  /** Positive = 1-based from start (1 = 1st letter). Negative = from end (-1 = last letter). */
  index: number
  value: string
}

export type WordOrigin = 'any' | 'dictionary' | 'invented'

export interface PatternRules {
  contains: string[]
  excludes: string[]
  startsWith: string
  endsWith: string
  positions: PositionRule[]
  minLength: number
  maxLength: number
  singleWordOnly: boolean
  realWordsOnly: boolean
  wordOrigin: WordOrigin
  dnaMatch: boolean
  lettersOnly: boolean
  pronounceableOnly: boolean
  wildcard: string
}

export function createEmptyRules(): PatternRules {
  return {
    contains: [],
    excludes: [],
    startsWith: '',
    endsWith: '',
    positions: [],
    minLength: 0,
    maxLength: 0,
    singleWordOnly: false,
    realWordsOnly: false,
    wordOrigin: 'any',
    dnaMatch: false,
    lettersOnly: false,
    pronounceableOnly: false,
    wildcard: '',
  }
}

export function resolveWordOrigin(rules: PatternRules): WordOrigin {
  if (rules.wordOrigin === 'dictionary' || rules.wordOrigin === 'invented') return rules.wordOrigin
  if (rules.realWordsOnly) return 'dictionary'
  return 'any'
}

const VALID_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const LETTERS_ONLY = /^[a-z]+$/

export function sanitizeStem(raw: string): string {
  let s = raw.trim().toLowerCase()
  const dot = s.indexOf('.')
  if (dot > 0) s = s.slice(0, dot)
  s = s
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
  if (s.length > 63) s = s.slice(0, 63).replace(/-+$/, '')
  return s
}

export function extractExplicitTld(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase()
  if (trimmed.includes(',') || trimmed.includes('\n')) return null
  const match = /^[a-z0-9-]+\.([a-z]{2,24})$/.exec(trimmed)
  return match ? match[1] : null
}

export function isVowel(ch: string): boolean {
  return ch === 'a' || ch === 'e' || ch === 'i' || ch === 'o' || ch === 'u' || ch === 'y'
}

export function isPronounceable(stem: string): boolean {
  if (stem.length < 2) return stem.length === 1
  let vowels = 0
  let consecV = 0
  let consecC = 0
  for (let i = 0; i < stem.length; i++) {
    const ch = stem[i]
    if (ch < 'a' || ch > 'z') continue
    if (isVowel(ch)) {
      vowels++
      consecV++
      consecC = 0
      if (consecV >= 4) return false
    } else {
      consecC++
      consecV = 0
      if (consecC >= 4) return false
    }
  }
  return vowels > 0
}

export function countActiveRules(rules: PatternRules): number {
  let count = 0
  count += rules.contains.filter((v) => v.trim().length > 0).length
  count += rules.excludes.filter((v) => v.trim().length > 0).length
  if (rules.startsWith.trim()) count++
  if (rules.endsWith.trim()) count++
  count += rules.positions.filter((p) => p.value.trim().length > 0 && p.index !== 0).length
  if (rules.minLength > 0 || rules.maxLength > 0) count++
  if (rules.wildcard.trim()) count++
  if (rules.lettersOnly) count++
  if (rules.pronounceableOnly) count++
  if (resolveWordOrigin(rules) !== 'any') count++
  if (rules.dnaMatch) count++
  return count
}

export function hasAnyRules(rules: PatternRules): boolean {
  return countActiveRules(rules) > 0 || rules.singleWordOnly
}

function matchPatternChar(ch: string, pat: string): boolean {
  if (pat === '?') return true
  if (pat === 'V') return ch >= 'a' && ch <= 'z' && isVowel(ch)
  if (pat === 'C') return ch >= 'a' && ch <= 'z' && !isVowel(ch)
  return ch === pat.toLowerCase()
}

export function matchWildcard(stem: string, pattern: string): boolean {
  let si = 0
  let pi = 0
  let starIdx = -1
  let matchIdx = 0
  while (si < stem.length) {
    if (pi < pattern.length && matchPatternChar(stem[si], pattern[pi])) {
      si++
      pi++
    } else if (pi < pattern.length && pattern[pi] === '*') {
      starIdx = pi
      matchIdx = si
      pi++
    } else if (starIdx !== -1) {
      pi = starIdx + 1
      matchIdx++
      si = matchIdx
    } else {
      return false
    }
  }
  while (pi < pattern.length && pattern[pi] === '*') pi++
  return pi === pattern.length
}

export function matchesRules(stem: string, rules: PatternRules, isSingleWord: boolean): boolean {
  const s = stem.trim().toLowerCase()
  if (!VALID_LABEL.test(s)) return false
  if (rules.minLength > 0 && s.length < rules.minLength) return false
  if (rules.maxLength > 0 && s.length > rules.maxLength) return false
  if (rules.singleWordOnly) {
    if (!isSingleWord || s.includes('-') || !LETTERS_ONLY.test(s)) return false
  }
  if (rules.lettersOnly && !LETTERS_ONLY.test(s)) return false
  if (rules.pronounceableOnly && !isPronounceable(s)) return false

  const sw = rules.startsWith.trim().toLowerCase()
  if (sw && !s.startsWith(sw)) return false

  const ew = rules.endsWith.trim().toLowerCase()
  if (ew && !s.endsWith(ew)) return false

  for (const needle of rules.contains) {
    const n = needle.trim().toLowerCase()
    if (n && !s.includes(n)) return false
  }

  for (const banned of rules.excludes) {
    const b = banned.trim().toLowerCase()
    if (b && s.includes(b)) return false
  }

  for (const pos of rules.positions) {
    const val = pos.value.trim().toLowerCase()
    if (!val || pos.index === 0) continue
    const start = pos.index > 0 ? pos.index - 1 : s.length + pos.index - (val.length - 1)
    if (start < 0 || start + val.length > s.length) return false
    if (s.slice(start, start + val.length) !== val) return false
  }

  const wc = rules.wildcard.trim()
  if (wc && !matchWildcard(s, wc)) return false

  return true
}

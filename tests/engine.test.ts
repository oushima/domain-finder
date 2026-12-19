import { describe, expect, it } from 'vitest'
import {
  countActiveRules,
  createEmptyRules,
  extractExplicitTld,
  matchesRules,
  sanitizeStem,
} from '../src/engine/patterns'
import {
  dnaSimilarity,
  findDomainHacks,
  generateCandidates,
  scoreCandidate,
} from '../src/engine/suggest'
import { enUS } from '../src/i18n/en'
import { ja } from '../src/i18n/ja'
import { nl } from '../src/i18n/nl'
import { convertFromUsd, formatPrice } from '../src/lib/currency'
import { buildShareUrl, parseShareUrl } from '../src/lib/shareUrl'
import { extractBuildHash } from '../src/lib/version'

describe('Pattern constraint engine', () => {
  it('matches combined contains, excludes, prefix, suffix, positions, length, and wildcard', () => {
    const rules = {
      ...createEmptyRules(),
      contains: ['r', 'la'],
      excludes: ['z'],
      startsWith: 'so',
      endsWith: 's',
      positions: [
        { id: '1', index: 1, value: 's' },
        { id: '2', index: 3, value: 'la' },
        { id: '3', index: -1, value: 's' },
      ],
      minLength: 5,
      maxLength: 8,
      singleWordOnly: true,
      lettersOnly: true,
      pronounceableOnly: true,
      wildcard: 's?lar*',
    }

    expect(matchesRules('solaris', rules, true)).toBe(true)
    expect(matchesRules('solaris', rules, false)).toBe(false)
    expect(matchesRules('solarz', rules, true)).toBe(false)
    expect(matchesRules('polaris', rules, true)).toBe(false)
    expect(countActiveRules(rules)).toBeGreaterThanOrEqual(9)
  })

  it('supports phonetic CVCV masks and sanitization', () => {
    const rules = { ...createEmptyRules(), wildcard: 'CVCV' }
    expect(matchesRules('sola', rules, true)).toBe(true)
    expect(matchesRules('aura', rules, true)).toBe(false)
    expect(sanitizeStem('  Solis.com ')).toBe('solis')
    expect(extractExplicitTld('solis.nl')).toBe('nl')
  })
})

describe('Candidate suggestion & brandability scoring', () => {
  it('generates candidates purely from pattern rules even without a search query', () => {
    const rules = {
      ...createEmptyRules(),
      startsWith: 's',
      contains: ['o'],
      singleWordOnly: true,
      minLength: 4,
      maxLength: 7,
    }
    const cands = generateCandidates('', 'solar', rules, 15)
    expect(cands.length).toBeGreaterThan(0)
    for (const c of cands) {
      expect(c.isSingleWord).toBe(true)
      expect(matchesRules(c.stem, rules, c.isSingleWord)).toBe(true)
    }
  })

  it('ranks short single-word .com above long hyphenated compounds', () => {
    const strong = scoreCandidate(
      {
        stem: 'solis',
        isSingleWord: true,
        isRealWord: true,
        isExact: true,
        relation: 'exact',
        vibe: 'solar',
      },
      'com',
      'solis',
    )
    const weak = scoreCandidate(
      {
        stem: 'get-solis-super-long',
        isSingleWord: false,
        isRealWord: false,
        isExact: false,
        relation: 'hack',
        vibe: 'solar',
      },
      'xyz',
      'solis',
    )
    expect(strong.score).toBeGreaterThan(weak.score)
  })

  it('supports Japanese & Dutch word vibes, real-words-only mode, and Brand DNA matching', () => {
    const jpReal = generateCandidates(
      '',
      'japanese',
      { ...createEmptyRules(), realWordsOnly: true },
      12,
    )
    expect(jpReal.length).toBeGreaterThan(0)
    expect(jpReal.every((c) => c.isRealWord)).toBe(true)

    const nlReal = generateCandidates(
      '',
      'dutch',
      { ...createEmptyRules(), realWordsOnly: true },
      12,
    )
    expect(nlReal.length).toBeGreaterThan(0)
    expect(nlReal.every((c) => c.isRealWord)).toBe(true)

    expect(dnaSimilarity('solis', 'lumen')).toBeGreaterThan(dnaSimilarity('solis', 'xkcd'))
    const dnaCands = generateCandidates(
      'solis',
      'any',
      { ...createEmptyRules(), dnaMatch: true, realWordsOnly: true },
      12,
    )
    expect(dnaCands.some((c) => c.relation === 'dna')).toBe(true)
  })
})

describe('Native localization parity & PWA version hash', () => {
  it('keeps identical key structures across EN, NL, and JA bundles', () => {
    const keysOf = (obj: Record<string, unknown>, prefix = ''): string[] =>
      Object.entries(obj).flatMap(([k, v]) =>
        typeof v === 'object' && v !== null
          ? keysOf(v as Record<string, unknown>, `${prefix}${k}.`)
          : [`${prefix}${k}`],
      )
    const enKeys = keysOf(enUS as unknown as Record<string, unknown>).sort()
    const nlKeys = keysOf(nl as unknown as Record<string, unknown>).sort()
    const jaKeys = keysOf(ja as unknown as Record<string, unknown>).sort()
    expect(nlKeys).toEqual(enKeys)
    expect(jaKeys).toEqual(enKeys)
  })

  it('extracts Vite production bundle hash cleanly for PWA updates', () => {
    const html = '<script type="module" src="./assets/index-AbC123xy.js"></script>'
    expect(extractBuildHash(html)).toBe('AbC123xy')
  })

  it('converts and formats currencies cleanly including zero-decimal JPY', () => {
    expect(convertFromUsd(10, 'USD')).toBe(10)
    expect(convertFromUsd(10, 'EUR')).toBeGreaterThan(0)
    expect(formatPrice(10, 'JPY')).not.toContain('.')
    expect(formatPrice(10.44, 'USD')).toContain('10.44')
  })

  it('detects domain hacks and round-trips shareable search URLs', () => {
    const hacks = findDomainHacks('kanso')
    expect(hacks.some((h) => h.stem === 'kan' && h.tld === 'so')).toBe(true)
    const studioHacks = findDomainHacks('studio')
    expect(studioHacks.some((h) => h.stem === 'stud' && h.tld === 'io')).toBe(true)

    const url = buildShareUrl(
      {
        query: 'solis',
        tlds: ['com', 'dev', 'nl'],
        vibe: 'japanese',
        rules: {
          ...createEmptyRules(),
          startsWith: 's',
          singleWordOnly: true,
          realWordsOnly: true,
          dnaMatch: true,
          positions: [{ id: 'p1', index: 1, value: 's' }],
        },
      },
      'https://example.test/',
    )
    const parsed = parseShareUrl(url)
    expect(parsed?.query).toBe('solis')
    expect(parsed?.tlds).toEqual(['com', 'dev', 'nl'])
    expect(parsed?.vibe).toBe('japanese')
    expect(parsed?.rules?.realWordsOnly).toBe(true)
    expect(parsed?.rules?.dnaMatch).toBe(true)
    expect(parsed?.rules?.positions[0]?.value).toBe('s')
  })
})

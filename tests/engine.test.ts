import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  countActiveRules,
  createEmptyRules,
  extractExplicitTld,
  matchesRules,
  matchesSoundFeel,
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
import { extractWikitextGloss, isInflectionDefinition, stripHtml } from '../src/lib/definitions'
import { buildHandleSkeleton, HANDLE_PLATFORMS } from '../src/lib/handles'
import { WORLD_LANGUAGES } from '../src/lib/languages'
import { buildShareUrl, parseShareUrl } from '../src/lib/shareUrl'
import {
  computeLookSimilarity,
  computeSoundSimilarity,
  rankSimilarWords,
  romanizeToStem,
} from '../src/lib/similarity'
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

  it('supports all world languages multiselect, real-words-only mode, Brand DNA, and multi-wave .com synthesis', () => {
    expect(WORLD_LANGUAGES.length).toBeGreaterThanOrEqual(60)
    const codes = new Set(WORLD_LANGUAGES.map((l) => l.code))
    expect(codes.size).toBe(WORLD_LANGUAGES.length)

    const jpReal = generateCandidates(
      '',
      'any',
      { ...createEmptyRules(), realWordsOnly: true },
      12,
      { languages: ['ja'] },
    )
    expect(jpReal.length).toBeGreaterThan(0)
    expect(jpReal.every((c) => c.isRealWord)).toBe(true)

    const multiLang = generateCandidates('', 'any', createEmptyRules(), 20, {
      languages: ['nl', 'is', 'ko'],
      tones: ['minimal', 'solar'],
      preferComAvailable: true,
      wave: 0,
    })
    expect(multiLang.length).toBeGreaterThanOrEqual(16)
    // Ensure strong prefix diversity so no single root ever dominates empty discovery
    const uniquePrefixes = new Set(multiLang.map((c) => c.stem.slice(0, 3)))
    expect(uniquePrefixes.size).toBeGreaterThanOrEqual(12)

    const wave1 = generateCandidates('', 'any', createEmptyRules(), 20, {
      languages: ['nl', 'is', 'ko'],
      tones: ['minimal', 'solar'],
      preferComAvailable: true,
      wave: 1,
      excludeStems: new Set(multiLang.map((c) => c.stem)),
    })
    expect(wave1.length).toBeGreaterThanOrEqual(16)
    expect(wave1.every((c) => !multiLang.some((m) => m.stem === c.stem))).toBe(true)

    // Single-words mode leads with genuine real dictionary words first, and real words outrank coined words
    const singleWave0 = generateCandidates(
      '',
      'any',
      { ...createEmptyRules(), singleWordOnly: true },
      20,
      {
        preferComAvailable: true,
        wave: 0,
      },
    )
    expect(singleWave0.slice(0, 12).every((c) => c.isRealWord)).toBe(true)
    const realScore = scoreCandidate(
      {
        stem: 'apricity',
        isSingleWord: true,
        isRealWord: true,
        isExact: false,
        relation: 'tone',
        vibe: 'solar',
      },
      'com',
      '',
    ).score
    const coinedScore = scoreCandidate(
      {
        stem: 'velorixa',
        isSingleWord: true,
        isRealWord: false,
        isExact: false,
        relation: 'tone',
        vibe: 'solar',
      },
      'com',
      '',
    ).score
    expect(realScore).toBeGreaterThan(coinedScore)

    // Dictionary-only and Invented-only filters strictly separate real words vs made-up names
    const dictOnly = generateCandidates(
      '',
      'any',
      { ...createEmptyRules(), wordOrigin: 'dictionary', realWordsOnly: true },
      20,
    )
    expect(dictOnly.length).toBeGreaterThan(0)
    expect(dictOnly.every((c) => c.isRealWord)).toBe(true)

    const inventedOnly = generateCandidates(
      '',
      'any',
      { ...createEmptyRules(), wordOrigin: 'invented', realWordsOnly: false },
      20,
    )
    expect(inventedOnly.length).toBeGreaterThan(0)
    expect(inventedOnly.every((c) => !c.isRealWord)).toBe(true)

    // Verify all 78 world languages have populated lazy-loaded dictionary files on disk
    const dictsDir = join(process.cwd(), 'public', 'dicts')
    for (const lang of WORLD_LANGUAGES) {
      const p = join(dictsDir, `${lang.code}.txt`)
      expect(existsSync(p), `missing dict for ${lang.code}`).toBe(true)
      const words = readFileSync(p, 'utf8').split('\n').filter(Boolean)
      expect(words.length, `too few words for ${lang.code}`).toBeGreaterThanOrEqual(900)
    }

    // Verify full dictionary integration with pattern rules (e.g. Dutch words starting with 'v')
    const nlDict = readFileSync(join(dictsDir, 'nl.txt'), 'utf8').split('\n').filter(Boolean)
    const nlMatches = generateCandidates(
      '',
      'any',
      { ...createEmptyRules(), startsWith: 'v', wordOrigin: 'dictionary', realWordsOnly: true },
      30,
      { languages: ['nl'], extraDictionaries: new Map([['nl', nlDict]]) },
    )
    expect(nlMatches.length).toBe(30)
    expect(nlMatches.every((c) => c.stem.startsWith('v') && c.isRealWord)).toBe(true)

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
        vibe: 'solar',
        tones: ['solar', 'minimal'],
        languages: ['ja', 'nl', 'is'],
        similarityAxes: ['look', 'sound', 'meaning'],
        similarityScope: 'selected',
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
    expect(parsed?.tones).toEqual(['solar', 'minimal'])
    expect(parsed?.languages).toEqual(['ja', 'nl', 'is'])
    expect(parsed?.similarityAxes).toEqual(['look', 'sound', 'meaning'])
    expect(parsed?.similarityScope).toBe('selected')
    expect(parsed?.rules?.realWordsOnly).toBe(true)
    expect(parsed?.rules?.dnaMatch).toBe(true)
    expect(parsed?.rules?.positions[0]?.value).toBe('s')
  })

  it('finds similar looking, sounding, and meaning words across selected or all 78 languages', () => {
    expect(computeLookSimilarity('euphoria', 'euforia')).toBeGreaterThan(
      computeLookSimilarity('euphoria', 'tractor'),
    )
    expect(computeSoundSimilarity('euphoria', 'euforia')).toBe(99)
    expect(computeSoundSimilarity('euphoria', 'astoria')).toBeGreaterThanOrEqual(60)

    expect(romanizeToStem('たこうかん, takōkan')).toBe('takokan')
    expect(romanizeToStem('ευφορία')).toBe('euforia')
    expect(romanizeToStem('félicité')).toBe('felicite')

    const dicts = new Map<string, string[]>([
      ['en', ['gloria', 'astoria', 'euphonia', 'tractor', 'bliss']],
      ['nl', ['euforie', 'verrukking', 'fiets']],
      ['it', ['euforia', 'gioia', 'tavolo']],
      ['ja', ['yuforia', 'kofuku', 'kuruma']],
    ])
    const remoteCloud = {
      meaning: [
        { stem: 'bliss', score: 96, language: 'en' },
        { stem: 'verrukking', score: 90, language: 'nl' },
        { stem: 'euforie', score: 94, language: 'nl' },
        { stem: 'euforia', score: 94, language: 'it' },
        { stem: 'kofuku', score: 88, language: 'ja' },
      ],
      sound: [{ stem: 'euphonia', score: 89, language: 'en' }],
      look: [{ stem: 'euphora', score: 91, language: 'en' }],
    }

    // All languages + all 3 axes: multi-axis hits (euforia / euforie) rank at top alongside meaning & sound gems
    const allMatches = rankSimilarWords({
      seed: 'euphoria',
      axes: ['look', 'sound', 'meaning'],
      dictionaries: dicts,
      allowedLanguages: null,
      remoteCloud,
      limit: 20,
    })
    expect(allMatches.some((m) => m.stem === 'euforia' && m.matchedAxes.length === 3)).toBe(true)
    expect(allMatches.some((m) => m.stem === 'euforie' && m.matchedAxes.length === 3)).toBe(true)
    expect(allMatches.some((m) => m.stem === 'bliss' && m.matchedAxes.includes('meaning'))).toBe(
      true,
    )
    expect(allMatches.some((m) => m.stem === 'kofuku' && m.language === 'ja')).toBe(true)
    expect(allMatches.some((m) => m.stem === 'tractor')).toBe(false)

    // Selected languages only (nl + ja): strictly excludes en and it words
    const nlJaOnly = rankSimilarWords({
      seed: 'euphoria',
      axes: ['look', 'sound', 'meaning'],
      dictionaries: dicts,
      allowedLanguages: new Set(['nl', 'ja']),
      remoteCloud,
      limit: 20,
    })
    expect(nlJaOnly.length).toBeGreaterThanOrEqual(3)
    expect(nlJaOnly.every((m) => m.language === 'nl' || m.language === 'ja')).toBe(true)

    // Verify all-core.txt covers all 78 languages
    const allCorePath = join(process.cwd(), 'public', 'dicts', 'all-core.txt')
    expect(existsSync(allCorePath)).toBe(true)
    const coreLines = readFileSync(allCorePath, 'utf8').split('\n').filter(Boolean)
    expect(coreLines.length).toBe(WORLD_LANGUAGES.length)

    // Verify grounded soundFeel filters out fairy/diminutive words while keeping bold classic words
    expect(matchesSoundFeel('claude', 'grounded')).toBe(true)
    expect(matchesSoundFeel('ecstasy', 'grounded')).toBe(true)
    expect(matchesSoundFeel('invictus', 'grounded')).toBe(true)
    expect(matchesSoundFeel('sparkle', 'grounded')).toBe(false)
    expect(matchesSoundFeel('fluffie', 'grounded')).toBe(false)
    expect(matchesSoundFeel('lumielle', 'grounded')).toBe(false)

    // Verify Wiktionary <style> / <script> blocks are stripped cleanly from definitions
    expect(
      stripHtml(
        'to place; to put <style data-mw-deduplicate="TemplateStyles:r1">.mw-parser-output .tag{font-style:italic}</style> to <b>lay</b><script>alert(1)</script>',
      ),
    ).toBe('to place; to put to lay')

    // Verify inflection vs standalone headword detection parity with solaris-mcp
    expect(
      isInflectionDefinition('(Verb) first-person singular perfect active indicative of abdō'),
    ).toBe(true)
    expect(isInflectionDefinition('(Noun) genitive singular of arx')).toBe(true)
    expect(isInflectionDefinition('(Noun) A Gaulish javelin')).toBe(false)
    expect(isInflectionDefinition('(Noun) a mediator , arbiter , umpire')).toBe(false)

    // Verify 9-platform handle skeleton parity with solaris-mcp
    const handles = buildHandleSkeleton('cissos')
    expect(handles.length).toBe(HANDLE_PLATFORMS.length)
    expect(handles.map((h) => h.platform)).toContain('Bluesky')
    expect(handles.find((h) => h.platform === 'GitHub')?.status).toBe('checking')
    expect(handles.find((h) => h.platform === 'X')?.status).toBe('manual_check')

    // Verify definitionFilter rule counting, URL round-trip, and wikitext gloss extraction
    const defRules = createEmptyRules()
    defRules.definitionFilter = 'defined'
    expect(countActiveRules(defRules)).toBe(1)
    const defUrl = buildShareUrl(
      { query: 'solis', tlds: ['com'], vibe: 'any', rules: defRules },
      'https://example.com/',
    )
    expect(parseShareUrl(defUrl)?.rules?.definitionFilter).toBe('defined')

    const undefRules = createEmptyRules()
    undefRules.definitionFilter = 'undefined'
    const undefUrl = buildShareUrl(
      { query: 'solis', tlds: ['com'], vibe: 'any', rules: undefRules },
      'https://example.com/',
    )
    expect(parseShareUrl(undefUrl)?.rules?.definitionFilter).toBe('undefined')

    const sampleWiki =
      '==Latin==\n===Noun===\n# {{lb|la|classical}} [[eclogue]], a chosen [[poem]]\n==English==\n===Noun===\n# test'
    expect(extractWikitextGloss(sampleWiki, ['la'])).toBe(
      '(Noun) (classical) eclogue, a chosen poem',
    )
  })
})

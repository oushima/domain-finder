import { createEmptyRules, resolveWordOrigin, type PatternRules } from '../engine/patterns'
import type { StyleTone, VibeId } from '../engine/suggest'
import type { SimilarityAxis, SimilarityLangScope } from './similarity'

export interface SharedSearchState {
  query: string
  tlds: string[]
  vibe: VibeId
  tones?: StyleTone[]
  languages?: string[]
  similarityAxes?: SimilarityAxis[]
  similarityScope?: SimilarityLangScope
  rules: PatternRules
}

const VALID_SIM_AXES = new Set<SimilarityAxis>(['look', 'sound', 'meaning'])

const VALID_STYLE_TONES = new Set<StyleTone>([
  'solar',
  'minimal',
  'tech',
  'nature',
  'craft',
  'playful',
])

export function buildShareUrl(state: SharedSearchState, baseHref: string): string {
  const url = new URL(baseHref)
  url.search = ''
  if (state.query.trim()) url.searchParams.set('q', state.query.trim())
  if (state.tlds.length > 0) url.searchParams.set('tlds', state.tlds.join(','))
  if (state.tones && state.tones.length > 0) {
    url.searchParams.set('tones', state.tones.join(','))
  } else if (state.vibe !== 'any') {
    url.searchParams.set('vibe', state.vibe)
  }
  if (state.languages && state.languages.length > 0) {
    url.searchParams.set('langs', state.languages.join(','))
  }
  if (state.similarityAxes && state.similarityAxes.length > 0) {
    url.searchParams.set('sim', state.similarityAxes.join(','))
    if (state.similarityScope === 'selected') {
      url.searchParams.set('simScope', 'selected')
    }
  }
  const r = state.rules
  if (r.contains.length > 0) url.searchParams.set('has', r.contains.join(','))
  if (r.excludes.length > 0) url.searchParams.set('no', r.excludes.join(','))
  if (r.startsWith) url.searchParams.set('sw', r.startsWith)
  if (r.endsWith) url.searchParams.set('ew', r.endsWith)
  if (r.minLength > 0) url.searchParams.set('min', String(r.minLength))
  if (r.maxLength > 0) url.searchParams.set('max', String(r.maxLength))
  if (r.wildcard) url.searchParams.set('mask', r.wildcard)
  if (r.singleWordOnly) url.searchParams.set('single', '1')
  const origin = resolveWordOrigin(r)
  if (origin === 'dictionary') url.searchParams.set('origin', 'dictionary')
  else if (origin === 'invented') url.searchParams.set('origin', 'invented')
  if (r.soundFeel && r.soundFeel !== 'any') url.searchParams.set('feel', r.soundFeel)
  if (r.definitionFilter && r.definitionFilter !== 'any') {
    url.searchParams.set('def', r.definitionFilter)
  }
  if (r.dnaMatch) url.searchParams.set('dna', '1')
  if (r.lettersOnly) url.searchParams.set('az', '1')
  if (r.pronounceableOnly) url.searchParams.set('pron', '1')
  if (r.positions.length > 0) {
    url.searchParams.set('pos', r.positions.map((p) => `${p.index}:${p.value}`).join(','))
  }
  return url.toString()
}

export function parseShareUrl(href: string): Partial<SharedSearchState> | null {
  try {
    const url = new URL(href)
    const p = url.searchParams
    const keys = [
      'q',
      'tlds',
      'vibe',
      'tones',
      'langs',
      'sim',
      'simScope',
      'has',
      'no',
      'sw',
      'ew',
      'min',
      'max',
      'mask',
      'single',
      'real',
      'origin',
      'feel',
      'def',
      'dna',
      'az',
      'pron',
      'pos',
    ]
    if (!keys.some((k) => p.has(k))) return null

    const rules = createEmptyRules()
    if (p.get('has')) rules.contains = p.get('has')!.split(',').filter(Boolean)
    if (p.get('no')) rules.excludes = p.get('no')!.split(',').filter(Boolean)
    if (p.get('sw')) rules.startsWith = p.get('sw')!.trim().toLowerCase()
    if (p.get('ew')) rules.endsWith = p.get('ew')!.trim().toLowerCase()
    if (p.get('min')) rules.minLength = Math.max(0, Number(p.get('min')) || 0)
    if (p.get('max')) rules.maxLength = Math.max(0, Number(p.get('max')) || 0)
    if (p.get('mask')) rules.wildcard = p.get('mask')!.trim()
    rules.singleWordOnly = p.get('single') === '1'
    const rawOrigin = p.get('origin')
    if (rawOrigin === 'dictionary' || p.get('real') === '1') {
      rules.wordOrigin = 'dictionary'
      rules.realWordsOnly = true
    } else if (rawOrigin === 'invented') {
      rules.wordOrigin = 'invented'
      rules.realWordsOnly = false
    } else {
      rules.wordOrigin = 'any'
      rules.realWordsOnly = false
    }
    const rawFeel = p.get('feel')
    rules.soundFeel =
      rawFeel === 'grounded' || rawFeel === 'crisp' || rawFeel === 'flowing' ? rawFeel : 'any'
    const rawDef = p.get('def')
    rules.definitionFilter = rawDef === 'defined' || rawDef === 'undefined' ? rawDef : 'any'
    rules.dnaMatch = p.get('dna') === '1'
    rules.lettersOnly = p.get('az') === '1'
    rules.pronounceableOnly = p.get('pron') === '1'

    if (p.get('pos')) {
      rules.positions = p
        .get('pos')!
        .split(',')
        .map((token, idx) => {
          const [rawIdx, val] = token.split(':')
          return {
            id: `url-${idx}`,
            index: Number(rawIdx) || 0,
            value: (val ?? '').trim().toLowerCase(),
          }
        })
        .filter((x) => x.index !== 0 && x.value.length > 0)
    }

    const rawVibe = p.get('vibe') ?? ''
    let tones: StyleTone[] = p.get('tones')
      ? p
          .get('tones')!
          .split(',')
          .map((x) => x.trim().toLowerCase())
          .filter((x): x is StyleTone => VALID_STYLE_TONES.has(x as StyleTone))
      : []
    let languages: string[] = p.get('langs')
      ? p
          .get('langs')!
          .split(',')
          .map((x) => x.trim().toLowerCase())
          .filter(Boolean)
      : []
    if (tones.length === 0 && VALID_STYLE_TONES.has(rawVibe as StyleTone)) {
      tones = [rawVibe as StyleTone]
    }
    if (languages.length === 0) {
      if (rawVibe === 'japanese') languages = ['ja']
      else if (rawVibe === 'dutch') languages = ['nl']
      else if (rawVibe === 'blend') languages = ['en', 'nl', 'ja']
    }

    const tlds = p.get('tlds')
      ? p
          .get('tlds')!
          .split(',')
          .map((t) => t.trim().toLowerCase().replace(/^\./, ''))
          .filter(Boolean)
      : undefined

    const similarityAxes: SimilarityAxis[] = p.get('sim')
      ? p
          .get('sim')!
          .split(',')
          .map((x) => x.trim().toLowerCase())
          .filter((x): x is SimilarityAxis => VALID_SIM_AXES.has(x as SimilarityAxis))
      : []
    const similarityScope: SimilarityLangScope =
      p.get('simScope') === 'selected' ? 'selected' : 'all'

    return {
      query: p.get('q') ?? '',
      tlds,
      vibe: tones[0] ?? 'any',
      tones,
      languages,
      similarityAxes,
      similarityScope,
      rules,
    }
  } catch {
    return null
  }
}

import { computed, ref } from 'vue'
import { enUS } from './en'
import { ja } from './ja'
import { nl } from './nl'
import type { Locale, Messages } from './types'

export type { Locale, Messages }

export const LOCALES: Array<{ code: Locale; label: string; short: string }> = [
  { code: 'en-US', label: 'English (US)', short: 'EN' },
  { code: 'nl', label: 'Nederlands', short: 'NL' },
  { code: 'ja', label: '日本語', short: 'JA' },
]

const STORAGE_KEY = 'solis-locale'

const bundles: Record<Locale, Messages> = {
  'en-US': enUS,
  nl,
  ja,
}

function readStoredLocale(): Locale {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'en-US' || raw === 'nl' || raw === 'ja') return raw
  } catch {
    /* Restricted storage. */
  }
  return 'en-US'
}

export const currentLocale = ref<Locale>(readStoredLocale())
export const t = computed<Messages>(() => bundles[currentLocale.value])

export function setLocale(locale: Locale): void {
  currentLocale.value = locale
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale
  }
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    /* Ignore storage errors. */
  }
}

export function fmt(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) =>
    key in vars ? String(vars[key]) : `{${key}}`,
  )
}

if (typeof document !== 'undefined') {
  document.documentElement.lang = currentLocale.value
}

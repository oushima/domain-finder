import { computed, ref } from 'vue'

export type ThemeMode = 'auto' | 'light' | 'dark'

const STORAGE_KEY = 'solis-theme'

function readStored(): ThemeMode {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'auto' || raw === 'light' || raw === 'dark') return raw
  } catch {
    /* Storage unavailable in restricted browser contexts. */
  }
  return 'auto'
}

const media =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : undefined

const systemDark = ref(media ? media.matches : false)
export const themeMode = ref<ThemeMode>(readStored())
export const resolvedTheme = computed<'light' | 'dark'>(() =>
  themeMode.value === 'auto' ? (systemDark.value ? 'dark' : 'light') : themeMode.value,
)

function syncDocument(): void {
  if (typeof document === 'undefined') return
  const theme = resolvedTheme.value
  document.documentElement.dataset.themeMode = themeMode.value
  document.documentElement.dataset.theme = theme
  const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
  const color = theme === 'dark' ? '#0A0A0B' : '#FAFAFB'
  for (const meta of Array.from(metas)) {
    meta.content = color
  }
}

export function setTheme(mode: ThemeMode): void {
  themeMode.value = mode
  try {
    localStorage.setItem(STORAGE_KEY, mode)
  } catch {
    /* Keep in-memory selection for this tab. */
  }
  syncDocument()
}

export function cycleTheme(): void {
  const order: ThemeMode[] = ['auto', 'light', 'dark']
  const next = order[(order.indexOf(themeMode.value) + 1) % order.length]
  setTheme(next)
}

if (media) {
  media.addEventListener('change', (event: MediaQueryListEvent) => {
    systemDark.value = event.matches
    syncDocument()
  })
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      const next = readStored()
      if (next !== themeMode.value) {
        themeMode.value = next
        syncDocument()
      }
    }
  })
}

syncDocument()

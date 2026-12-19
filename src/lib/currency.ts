import { computed, ref } from 'vue'
import type { FlagCode } from '../components/FlagIcon.vue'

export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'JPY'
  | 'GBP'
  | 'CAD'
  | 'AUD'
  | 'CHF'
  | 'SEK'
  | 'NOK'
  | 'DKK'
  | 'PLN'
  | 'CZK'
  | 'HUF'
  | 'CNY'
  | 'HKD'
  | 'SGD'
  | 'KRW'
  | 'INR'
  | 'BRL'
  | 'MXN'
  | 'NZD'
  | 'ZAR'
  | 'TRY'
  | 'ILS'
  | 'PHP'
  | 'THB'
  | 'IDR'

export type CurrencyMode = 'auto' | CurrencyCode

export interface CurrencyDescriptor {
  code: CurrencyCode
  symbol: string
  name: string
  flag: FlagCode
  countries: string
}

export const SUPPORTED_CURRENCIES: CurrencyDescriptor[] = [
  {
    code: 'USD',
    symbol: '$',
    name: 'US Dollar',
    flag: 'US',
    countries: 'United States USA America Verenigde Staten Amerika アメリカ 米国',
  },
  {
    code: 'EUR',
    symbol: '€',
    name: 'Euro',
    flag: 'EU',
    countries:
      'Europe Netherlands Nederland Germany Duitsland France Frankrijk Spain Spanje Italy Italie Belgium Belgie Austria Ireland Finland Portugal Greece ヨーロッパ オランダ ドイツ フランス イタリア スペイン',
  },
  {
    code: 'JPY',
    symbol: '¥',
    name: 'Japanese Yen',
    flag: 'JP',
    countries: 'Japan Tokyo 日本 円 ジャパン',
  },
  {
    code: 'GBP',
    symbol: '£',
    name: 'British Pound',
    flag: 'GB',
    countries:
      'United Kingdom UK Great Britain England Scotland Wales Verenigd Koninkrijk Engeland イギリス 英国 ポンド',
  },
  { code: 'CAD', symbol: 'CA$', name: 'Canadian Dollar', flag: 'CA', countries: 'Canada カナダ' },
  {
    code: 'AUD',
    symbol: 'A$',
    name: 'Australian Dollar',
    flag: 'AU',
    countries: 'Australia Australie オーストラリア',
  },
  {
    code: 'CHF',
    symbol: 'CHF',
    name: 'Swiss Franc',
    flag: 'CH',
    countries: 'Switzerland Zwitserland Schweiz Suisse スイス',
  },
  {
    code: 'SEK',
    symbol: 'kr',
    name: 'Swedish Krona',
    flag: 'SE',
    countries: 'Sweden Zweden Sverige スウェーデン',
  },
  {
    code: 'NOK',
    symbol: 'kr',
    name: 'Norwegian Krone',
    flag: 'NO',
    countries: 'Norway Noorwegen Norge ノルウェー',
  },
  {
    code: 'DKK',
    symbol: 'kr',
    name: 'Danish Krone',
    flag: 'DK',
    countries: 'Denmark Denemarken Danmark デンマーク',
  },
  {
    code: 'PLN',
    symbol: 'zł',
    name: 'Polish Złoty',
    flag: 'PL',
    countries: 'Poland Polen Polska ポーランド',
  },
  {
    code: 'CZK',
    symbol: 'Kč',
    name: 'Czech Koruna',
    flag: 'CZ',
    countries: 'Czechia Czech Republic Tsjechie チェコ',
  },
  {
    code: 'HUF',
    symbol: 'Ft',
    name: 'Hungarian Forint',
    flag: 'HU',
    countries: 'Hungary Hongarije ハンガリー',
  },
  {
    code: 'CNY',
    symbol: '¥',
    name: 'Chinese Yuan',
    flag: 'CN',
    countries: 'China Renminbi RMB 中国 元',
  },
  { code: 'HKD', symbol: 'HK$', name: 'Hong Kong Dollar', flag: 'HK', countries: 'Hong Kong 香港' },
  {
    code: 'SGD',
    symbol: 'S$',
    name: 'Singapore Dollar',
    flag: 'SG',
    countries: 'Singapore シンガポール',
  },
  {
    code: 'KRW',
    symbol: '₩',
    name: 'South Korean Won',
    flag: 'KR',
    countries: 'South Korea Korea Zuid-Korea 韓国 ウォン',
  },
  { code: 'INR', symbol: '₹', name: 'Indian Rupee', flag: 'IN', countries: 'India インド ルピー' },
  {
    code: 'BRL',
    symbol: 'R$',
    name: 'Brazilian Real',
    flag: 'BR',
    countries: 'Brazil Brazilie ブラジル',
  },
  { code: 'MXN', symbol: 'MX$', name: 'Mexican Peso', flag: 'MX', countries: 'Mexico メキシコ' },
  {
    code: 'NZD',
    symbol: 'NZ$',
    name: 'New Zealand Dollar',
    flag: 'NZ',
    countries: 'New Zealand Nieuw-Zeeland ニュージーランド',
  },
  {
    code: 'ZAR',
    symbol: 'R',
    name: 'South African Rand',
    flag: 'ZA',
    countries: 'South Africa Zuid-Afrika 南アフリカ',
  },
  {
    code: 'TRY',
    symbol: '₺',
    name: 'Turkish Lira',
    flag: 'TR',
    countries: 'Turkey Turkiye Turkije トルコ',
  },
  { code: 'ILS', symbol: '₪', name: 'Israeli Shekel', flag: 'IL', countries: 'Israel イスラエル' },
  {
    code: 'PHP',
    symbol: '₱',
    name: 'Philippine Peso',
    flag: 'PH',
    countries: 'Philippines Filipijnen フィリピン',
  },
  { code: 'THB', symbol: '฿', name: 'Thai Baht', flag: 'TH', countries: 'Thailand タイ バーツ' },
  {
    code: 'IDR',
    symbol: 'Rp',
    name: 'Indonesian Rupiah',
    flag: 'ID',
    countries: 'Indonesia Indonesie インドネシア',
  },
]

export function getCurrencyFlag(code: CurrencyCode): FlagCode {
  return SUPPORTED_CURRENCIES.find((c) => c.code === code)?.flag ?? 'US'
}

const ZERO_DECIMAL_CURRENCIES = new Set<CurrencyCode>(['JPY', 'KRW', 'HUF', 'IDR'])

const MODE_KEY = 'solis-currency-mode'
const RATES_KEY = 'solis-fx-rates-v2'
const RATES_TTL_MS = 6 * 60 * 60 * 1000

const FALLBACK_RATES: Record<CurrencyCode, number> = {
  USD: 1,
  EUR: 0.92,
  JPY: 152,
  GBP: 0.79,
  CAD: 1.38,
  AUD: 1.53,
  CHF: 0.88,
  SEK: 10.6,
  NOK: 10.9,
  DKK: 6.86,
  PLN: 3.98,
  CZK: 23.3,
  HUF: 368,
  CNY: 7.24,
  HKD: 7.78,
  SGD: 1.34,
  KRW: 1380,
  INR: 84.2,
  BRL: 5.75,
  MXN: 19.9,
  NZD: 1.67,
  ZAR: 17.8,
  TRY: 34.4,
  ILS: 3.72,
  PHP: 58.2,
  THB: 34.1,
  IDR: 15750,
}

const EURO_REGIONS = new Set([
  'NL',
  'DE',
  'FR',
  'ES',
  'IT',
  'PT',
  'BE',
  'AT',
  'IE',
  'FI',
  'GR',
  'LU',
  'SK',
  'SI',
  'EE',
  'LV',
  'LT',
  'CY',
  'MT',
  'HR',
])

const REGION_TO_CURRENCY: Record<string, CurrencyCode> = {
  JP: 'JPY',
  GB: 'GBP',
  UK: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  CH: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  CZ: 'CZK',
  HU: 'HUF',
  CN: 'CNY',
  HK: 'HKD',
  SG: 'SGD',
  KR: 'KRW',
  IN: 'INR',
  BR: 'BRL',
  MX: 'MXN',
  NZ: 'NZD',
  ZA: 'ZAR',
  TR: 'TRY',
  IL: 'ILS',
  PH: 'PHP',
  TH: 'THB',
  ID: 'IDR',
}

const EURO_TZ_PREFIXES = [
  'Europe/Amsterdam',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Brussels',
  'Europe/Vienna',
  'Europe/Dublin',
  'Europe/Helsinki',
  'Europe/Lisbon',
  'Europe/Athens',
  'Europe/Luxembourg',
  'Europe/Bratislava',
  'Europe/Ljubljana',
  'Europe/Tallinn',
  'Europe/Riga',
  'Europe/Vilnius',
  'Europe/Zagreb',
  'Europe/Malta',
]

export function detectBrowserCurrency(): CurrencyCode {
  if (typeof navigator === 'undefined') return 'USD'

  const langs = [...(navigator.languages ?? []), navigator.language].filter(Boolean)
  for (const lang of langs) {
    const parts = lang.split(/[-_]/)
    const region = parts[1]?.toUpperCase()
    if (region) {
      if (EURO_REGIONS.has(region)) return 'EUR'
      if (region in REGION_TO_CURRENCY) return REGION_TO_CURRENCY[region]
      if (region === 'US') break
    }
    const base = parts[0]?.toLowerCase()
    if (base === 'nl' || base === 'de' || base === 'fr' || base === 'es' || base === 'it') {
      return 'EUR'
    }
    if (base === 'ja') return 'JPY'
    if (base === 'sv') return 'SEK'
    if (base === 'ko') return 'KRW'
    if (base === 'pl') return 'PLN'
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    if (EURO_TZ_PREFIXES.some((prefix) => tz.startsWith(prefix))) return 'EUR'
    if (tz === 'Asia/Tokyo') return 'JPY'
    if (tz === 'Europe/London') return 'GBP'
    if (tz === 'Europe/Zurich') return 'CHF'
    if (tz === 'Europe/Stockholm') return 'SEK'
    if (tz === 'Europe/Oslo') return 'NOK'
    if (tz === 'Europe/Copenhagen') return 'DKK'
    if (tz === 'Europe/Warsaw') return 'PLN'
    if (tz === 'Asia/Seoul') return 'KRW'
    if (tz === 'Asia/Singapore') return 'SGD'
    if (tz === 'Asia/Hong_Kong') return 'HKD'
    if (tz === 'Asia/Kolkata') return 'INR'
    if (tz.startsWith('Australia/')) return 'AUD'
    if (tz.startsWith('Pacific/Auckland')) return 'NZD'
    if (
      tz.startsWith('America/Toronto') ||
      tz.startsWith('America/Vancouver') ||
      tz.startsWith('America/Montreal')
    ) {
      return 'CAD'
    }
  } catch {
    /* Intl timezone unavailable. */
  }

  return 'USD'
}

function readStoredMode(): CurrencyMode {
  try {
    const raw = localStorage.getItem(MODE_KEY)
    if (raw === 'auto' || SUPPORTED_CURRENCIES.some((c) => c.code === raw)) {
      return raw as CurrencyMode
    }
  } catch {
    /* Restricted storage. */
  }
  return 'auto'
}

interface StoredRates {
  rates: Record<CurrencyCode, number>
  updatedAt: number
}

function readStoredRates(): StoredRates | null {
  try {
    const raw = localStorage.getItem(RATES_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredRates>
    if (parsed.rates && typeof parsed.updatedAt === 'number') {
      return {
        rates: { ...FALLBACK_RATES, ...parsed.rates, USD: 1 },
        updatedAt: parsed.updatedAt,
      }
    }
  } catch {
    /* Ignore invalid cache. */
  }
  return null
}

const cached = readStoredRates()

export const detectedCurrency = ref<CurrencyCode>(detectBrowserCurrency())
export const currencyMode = ref<CurrencyMode>(readStoredMode())
export const exchangeRates = ref<Record<CurrencyCode, number>>(
  cached?.rates ?? { ...FALLBACK_RATES },
)
export const ratesLive = ref(Boolean(cached))

export const activeCurrency = computed<CurrencyCode>(() =>
  currencyMode.value === 'auto' ? detectedCurrency.value : currencyMode.value,
)

export function setCurrency(mode: CurrencyMode): void {
  currencyMode.value = mode
  try {
    localStorage.setItem(MODE_KEY, mode)
  } catch {
    /* Keep in-memory choice. */
  }
}

export function convertFromUsd(usd: number, target: CurrencyCode = activeCurrency.value): number {
  const rate = exchangeRates.value[target] ?? 1
  return usd * rate
}

export function formatPrice(usd: number, target: CurrencyCode = activeCurrency.value): string {
  const amount = convertFromUsd(usd, target)
  const zeroDecimals = ZERO_DECIMAL_CURRENCIES.has(target)
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: target,
      minimumFractionDigits: zeroDecimals ? 0 : 2,
      maximumFractionDigits: zeroDecimals ? 0 : 2,
    }).format(zeroDecimals ? Math.round(amount) : amount)
  } catch {
    const sym = SUPPORTED_CURRENCIES.find((c) => c.code === target)?.symbol ?? '$'
    return `${sym}${zeroDecimals ? Math.round(amount) : amount.toFixed(2)}`
  }
}

let fetchInFlight: Promise<void> | null = null

export async function refreshExchangeRates(): Promise<void> {
  if (typeof fetch !== 'function') return
  const existing = readStoredRates()
  if (existing && Date.now() - existing.updatedAt < RATES_TTL_MS) {
    exchangeRates.value = existing.rates
    ratesLive.value = true
    return
  }
  if (fetchInFlight) return fetchInFlight

  fetchInFlight = (async () => {
    const endpoints = [
      'https://api.frankfurter.app/latest?from=USD',
      'https://open.er-api.com/v6/latest/USD',
    ]
    for (const url of endpoints) {
      try {
        const controller = new AbortController()
        const timer = window.setTimeout(() => controller.abort(), 4500)
        const res = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        })
        window.clearTimeout(timer)
        if (!res.ok) continue
        const data = (await res.json()) as { rates?: Record<string, number> }
        if (!data.rates || typeof data.rates.EUR !== 'number') continue

        const merged: Record<CurrencyCode, number> = { ...FALLBACK_RATES, USD: 1 }
        for (const c of SUPPORTED_CURRENCIES) {
          const val = data.rates[c.code]
          if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
            merged[c.code] = val
          }
        }
        exchangeRates.value = merged
        ratesLive.value = true
        try {
          localStorage.setItem(RATES_KEY, JSON.stringify({ rates: merged, updatedAt: Date.now() }))
        } catch {
          /* Restricted storage. */
        }
        return
      } catch {
        /* Try next endpoint cleanly. */
      }
    }
  })().finally(() => {
    fetchInFlight = null
  })

  return fetchInFlight
}

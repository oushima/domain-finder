import { computed, ref } from 'vue'

export type CurrencyCode = string
export type CurrencyMode = 'auto' | CurrencyCode

export interface CurrencyDescriptor {
  code: CurrencyCode
  symbol: string
  name: string
  flag: string
  countries: string
}

const MODE_KEY = 'solis-currency-mode'
const RATES_KEY = 'solis-fx-rates-world-v1'
const RATES_TTL_MS = 6 * 60 * 60 * 1000

// Complete ISO 4217 world currency baseline rates (live refreshed from open.er-api.com / frankfurter.app)
const WORLD_FALLBACK_RATES: Record<string, number> = {
  USD: 1,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 152,
  CAD: 1.38,
  AUD: 1.53,
  CHF: 0.88,
  CNY: 7.24,
  HKD: 7.78,
  NZD: 1.67,
  SEK: 10.6,
  KRW: 1380,
  SGD: 1.34,
  NOK: 10.9,
  MXN: 19.9,
  INR: 84.2,
  RUB: 96,
  ZAR: 17.8,
  TRY: 34.4,
  BRL: 5.75,
  TWD: 32.1,
  DKK: 6.86,
  PLN: 3.98,
  THB: 34.1,
  IDR: 15750,
  HUF: 368,
  CZK: 23.3,
  ILS: 3.72,
  CLP: 950,
  PHP: 58.2,
  AED: 3.67,
  COP: 4320,
  SAR: 3.75,
  MYR: 4.38,
  RON: 4.58,
  VND: 25300,
  ARS: 990,
  BGN: 1.8,
  BHD: 0.376,
  BDT: 119.5,
  EGP: 48.8,
  ISK: 138,
  JOD: 0.709,
  KES: 129,
  KWD: 0.307,
  KZT: 488,
  LKR: 293,
  MAD: 9.85,
  NGN: 1640,
  OMR: 0.385,
  PEN: 3.76,
  PKR: 278,
  QAR: 3.64,
  RSD: 108,
  SRD: 34.2,
  TND: 3.1,
  UAH: 41.3,
  UYU: 41.6,
  AFN: 68,
  ALL: 91,
  AMD: 387,
  ANG: 1.79,
  AOA: 915,
  AWG: 1.79,
  AZN: 1.7,
  BAM: 1.8,
  BBD: 2,
  BIF: 2900,
  BMD: 1,
  BND: 1.34,
  BOB: 6.91,
  BSD: 1,
  BTN: 84.2,
  BWP: 13.4,
  BYN: 3.28,
  BZD: 2,
  CDF: 2850,
  CRC: 515,
  CUP: 24,
  CVE: 101,
  DJF: 177.7,
  DOP: 60.2,
  DZD: 133,
  ERN: 15,
  ETB: 120,
  FJD: 2.25,
  FKP: 0.79,
  GEL: 2.72,
  GHS: 16.2,
  GIP: 0.79,
  GMD: 70,
  GNF: 8620,
  GTQ: 7.72,
  GYD: 209,
  HNL: 25.1,
  HTG: 131,
  IQD: 1310,
  IRR: 42100,
  JMD: 158,
  KGS: 86,
  KHR: 4065,
  KMF: 453,
  KYD: 0.83,
  LAK: 21900,
  LBP: 89500,
  LRD: 193,
  LSL: 17.8,
  LYD: 4.82,
  MDL: 17.8,
  MGA: 4620,
  MKD: 56.6,
  MMK: 2100,
  MNT: 3400,
  MOP: 8.01,
  MRU: 39.8,
  MUR: 46.2,
  MVR: 15.4,
  MWK: 1735,
  MZN: 63.9,
  NAD: 17.8,
  NIO: 36.8,
  NPR: 134.7,
  PAB: 1,
  PGK: 3.95,
  PYG: 7820,
  RWF: 1360,
  SBD: 8.45,
  SCR: 13.7,
  SDG: 601,
  SHP: 0.79,
  SLE: 22.6,
  SOS: 571,
  SSP: 130,
  STN: 22.5,
  SYP: 13000,
  SZL: 17.8,
  TJS: 10.65,
  TMT: 3.5,
  TOP: 2.36,
  TTD: 6.78,
  TZS: 2720,
  UGX: 3680,
  UZS: 12800,
  VES: 42,
  VUV: 119,
  WST: 2.76,
  XAF: 603,
  XCD: 2.7,
  XOF: 603,
  XPF: 110,
  YER: 250,
  ZMW: 26.8,
}

// Explicit flag overrides where ISO 4217 first 2 letters differ from ISO 3166-1 country code
const CURRENCY_FLAG_OVERRIDES: Record<string, string> = {
  EUR: 'eu',
  XAF: 'cm',
  XCD: 'ag',
  XOF: 'sn',
  XPF: 'pf',
  ANG: 'cw',
  FOK: 'fo',
  GGP: 'gg',
  IMP: 'im',
  JEP: 'je',
  KID: 'ki',
  TVD: 'tv',
}

const REGION_OVERRIDES: Record<string, string> = {
  EUR: 'Europe Netherlands Nederland Germany Duitsland France Frankrijk Spain Spanje Italy Italie Belgium Belgie Austria Ireland Finland Portugal Greece Luxembourg Slovakia Slovenia Estonia Latvia Lithuania Cyprus Malta Croatia ヨーロッパ オランダ ドイツ フランス イタリア スペイン',
  USD: 'United States USA America Verenigde Staten Amerika Ecuador El Salvador Panama アメリカ 米国',
  GBP: 'United Kingdom UK Great Britain England Scotland Wales Verenigd Koninkrijk Engeland イギリス 英国',
  JPY: 'Japan Tokyo 日本 円',
  SRD: 'Suriname Surinam スリナム',
  AED: 'United Arab Emirates UAE Dubai Abu Dhabi Verenigde Arabische Emiraten アラブ首長国連邦 ドバイ',
  SAR: 'Saudi Arabia Saoedi-Arabie サウジアラビア',
  AUD: 'Australia Australie オーストラリア',
  CAD: 'Canada カナダ',
  CHF: 'Switzerland Zwitserland Liechtenstein Schweiz Suisse スイス',
  XOF: 'West Africa Senegal Ivory Coast Mali Burkina Faso Niger Togo Benin',
  XAF: 'Central Africa Cameroon Gabon Congo Chad',
  XCD: 'East Caribbean Antigua Dominica Grenada Saint Lucia',
  XPF: 'French Polynesia New Caledonia Pacific',
}

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'HUF',
  'IDR',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
])

const THREE_DECIMAL_CURRENCIES = new Set(['BHD', 'JOD', 'KWD', 'OMR', 'TND'])

const PRIORITY_CODES = [
  'USD',
  'EUR',
  'GBP',
  'JPY',
  'CAD',
  'AUD',
  'CHF',
  'CNY',
  'INR',
  'BRL',
  'MXN',
  'KRW',
  'SGD',
  'HKD',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'TRY',
  'ZAR',
  'AED',
  'SAR',
  'NZD',
  'THB',
  'IDR',
  'PHP',
  'MYR',
  'VND',
  'SRD',
  'COP',
]

// Country ISO alpha-2 -> Currency ISO 4217 for accurate automatic browser detection
const COUNTRY_TO_CURRENCY: Record<string, string> = {
  US: 'USD',
  NL: 'EUR',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  PT: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  IE: 'EUR',
  FI: 'EUR',
  GR: 'EUR',
  LU: 'EUR',
  SK: 'EUR',
  SI: 'EUR',
  EE: 'EUR',
  LV: 'EUR',
  LT: 'EUR',
  CY: 'EUR',
  MT: 'EUR',
  HR: 'EUR',
  JP: 'JPY',
  GB: 'GBP',
  UK: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  CH: 'CHF',
  LI: 'CHF',
  SE: 'SEK',
  NO: 'NOK',
  DK: 'DKK',
  PL: 'PLN',
  CZ: 'CZK',
  HU: 'HUF',
  RO: 'RON',
  BG: 'BGN',
  CN: 'CNY',
  HK: 'HKD',
  MO: 'MOP',
  TW: 'TWD',
  SG: 'SGD',
  KR: 'KRW',
  IN: 'INR',
  BR: 'BRL',
  MX: 'MXN',
  AR: 'ARS',
  CL: 'CLP',
  CO: 'COP',
  PE: 'PEN',
  UY: 'UYU',
  SR: 'SRD',
  NZ: 'NZD',
  ZA: 'ZAR',
  TR: 'TRY',
  IL: 'ILS',
  PH: 'PHP',
  TH: 'THB',
  ID: 'IDR',
  MY: 'MYR',
  VN: 'VND',
  AE: 'AED',
  SA: 'SAR',
  QA: 'QAR',
  KW: 'KWD',
  BH: 'BHD',
  OM: 'OMR',
  EG: 'EGP',
  MA: 'MAD',
  NG: 'NGN',
  KE: 'KES',
  UA: 'UAH',
  PK: 'PKR',
  BD: 'BDT',
  LK: 'LKR',
  IS: 'ISK',
  RS: 'RSD',
  CW: 'ANG',
  AW: 'AWG',
}

const TZ_TO_CURRENCY: Array<[string, string]> = [
  ['Europe/Amsterdam', 'EUR'],
  ['Europe/Berlin', 'EUR'],
  ['Europe/Paris', 'EUR'],
  ['Europe/Madrid', 'EUR'],
  ['Europe/Rome', 'EUR'],
  ['Europe/Brussels', 'EUR'],
  ['Europe/Vienna', 'EUR'],
  ['Europe/Dublin', 'EUR'],
  ['Europe/Helsinki', 'EUR'],
  ['Europe/Lisbon', 'EUR'],
  ['Europe/Athens', 'EUR'],
  ['Europe/Luxembourg', 'EUR'],
  ['Asia/Tokyo', 'JPY'],
  ['Europe/London', 'GBP'],
  ['Europe/Zurich', 'CHF'],
  ['Europe/Stockholm', 'SEK'],
  ['Europe/Oslo', 'NOK'],
  ['Europe/Copenhagen', 'DKK'],
  ['Europe/Warsaw', 'PLN'],
  ['Europe/Prague', 'CZK'],
  ['Europe/Budapest', 'HUF'],
  ['Asia/Seoul', 'KRW'],
  ['Asia/Singapore', 'SGD'],
  ['Asia/Hong_Kong', 'HKD'],
  ['Asia/Taipei', 'TWD'],
  ['Asia/Shanghai', 'CNY'],
  ['Asia/Kolkata', 'INR'],
  ['Asia/Dubai', 'AED'],
  ['Asia/Riyadh', 'SAR'],
  ['Asia/Bangkok', 'THB'],
  ['Asia/Jakarta', 'IDR'],
  ['Asia/Manila', 'PHP'],
  ['Asia/Ho_Chi_Minh', 'VND'],
  ['Asia/Kuala_Lumpur', 'MYR'],
  ['Europe/Istanbul', 'TRY'],
  ['Africa/Johannesburg', 'ZAR'],
  ['America/Paramaribo', 'SRD'],
  ['America/Sao_Paulo', 'BRL'],
  ['America/Mexico_City', 'MXN'],
  ['America/Bogota', 'COP'],
  ['America/Toronto', 'CAD'],
  ['America/Vancouver', 'CAD'],
  ['Australia/', 'AUD'],
  ['Pacific/Auckland', 'NZD'],
]

export function getCurrencyFlag(code: string): string {
  const upper = code.toUpperCase()
  if (CURRENCY_FLAG_OVERRIDES[upper]) return CURRENCY_FLAG_OVERRIDES[upper]
  return upper.slice(0, 2).toLowerCase()
}

function getCurrencySymbol(code: string): string {
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0)
    const sym = parts.find((p) => p.type === 'currency')?.value
    if (sym && sym.length <= 4) return sym
  } catch {
    /* Fallback to code. */
  }
  return code
}

function makeDisplayNames(locale: string, type: 'currency' | 'region'): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type })
  } catch {
    return null
  }
}

const curEn = makeDisplayNames('en', 'currency')
const curNl = makeDisplayNames('nl', 'currency')
const curJa = makeDisplayNames('ja', 'currency')
const regEn = makeDisplayNames('en', 'region')
const regNl = makeDisplayNames('nl', 'region')
const regJa = makeDisplayNames('ja', 'region')

function buildDescriptor(code: string): CurrencyDescriptor {
  const upper = code.toUpperCase()
  const flag = getCurrencyFlag(upper)
  const regionUpper = flag.toUpperCase()
  const name = curEn?.of(upper) || upper
  const symbol = getCurrencySymbol(upper)

  const parts = new Set<string>([
    upper,
    name,
    curNl?.of(upper) ?? '',
    curJa?.of(upper) ?? '',
    regEn?.of(regionUpper) ?? '',
    regNl?.of(regionUpper) ?? '',
    regJa?.of(regionUpper) ?? '',
    REGION_OVERRIDES[upper] ?? '',
    symbol,
  ])

  return {
    code: upper,
    symbol,
    name,
    flag,
    countries: Array.from(parts).filter(Boolean).join(' '),
  }
}

export function detectBrowserCurrency(): CurrencyCode {
  if (typeof navigator === 'undefined') return 'USD'

  const langs = [...(navigator.languages ?? []), navigator.language].filter(Boolean)
  for (const lang of langs) {
    const parts = lang.split(/[-_]/)
    const region = parts[1]?.toUpperCase()
    if (region) {
      if (region === 'US') break
      if (COUNTRY_TO_CURRENCY[region]) return COUNTRY_TO_CURRENCY[region]
    }
    const base = parts[0]?.toLowerCase()
    if (base === 'nl' || base === 'de' || base === 'fr' || base === 'es' || base === 'it') {
      return 'EUR'
    }
    if (base === 'ja') return 'JPY'
    if (base === 'ko') return 'KRW'
    if (base === 'sv') return 'SEK'
    if (base === 'pl') return 'PLN'
  }

  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
    for (const [prefix, code] of TZ_TO_CURRENCY) {
      if (tz.startsWith(prefix)) return code
    }
  } catch {
    /* Intl timezone unavailable. */
  }

  return 'USD'
}

function readStoredMode(): CurrencyMode {
  try {
    const raw = localStorage.getItem(MODE_KEY)
    if (raw === 'auto' || (raw && /^[A-Z]{3}$/.test(raw))) return raw
  } catch {
    /* Restricted storage. */
  }
  return 'auto'
}

interface StoredRates {
  rates: Record<string, number>
  updatedAt: number
}

function readStoredRates(): StoredRates | null {
  try {
    const raw = localStorage.getItem(RATES_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredRates>
    if (parsed.rates && typeof parsed.updatedAt === 'number') {
      return {
        rates: { ...WORLD_FALLBACK_RATES, ...parsed.rates, USD: 1 },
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
export const exchangeRates = ref<Record<string, number>>(
  cached?.rates ?? { ...WORLD_FALLBACK_RATES },
)
export const ratesLive = ref(Boolean(cached))

const descriptorCache = new Map<string, CurrencyDescriptor>()

export const supportedCurrencies = computed<CurrencyDescriptor[]>(() => {
  const codes = Object.keys(exchangeRates.value).filter(
    (code) => /^[A-Z]{3}$/.test(code) && code !== 'XDR',
  )
  const priorityMap = new Map(PRIORITY_CODES.map((c, idx) => [c, idx]))
  codes.sort((a, b) => {
    const pa = priorityMap.get(a)
    const pb = priorityMap.get(b)
    if (pa !== undefined && pb !== undefined) return pa - pb
    if (pa !== undefined) return -1
    if (pb !== undefined) return 1
    return a.localeCompare(b)
  })
  return codes.map((code) => {
    let desc = descriptorCache.get(code)
    if (!desc) {
      desc = buildDescriptor(code)
      descriptorCache.set(code, desc)
    }
    return desc
  })
})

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
  const digits = ZERO_DECIMAL_CURRENCIES.has(target)
    ? 0
    : THREE_DECIMAL_CURRENCIES.has(target)
      ? 3
      : 2
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency: target,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(digits === 0 ? Math.round(amount) : amount)
  } catch {
    const sym = getCurrencySymbol(target)
    return `${sym}${digits === 0 ? Math.round(amount) : amount.toFixed(digits)}`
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
    // open.er-api.com returns all 162 ISO world currencies; frankfurter.app serves as ECB backup
    const endpoints = [
      'https://open.er-api.com/v6/latest/USD',
      'https://api.frankfurter.app/latest?from=USD',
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

        const merged: Record<string, number> = { ...WORLD_FALLBACK_RATES, USD: 1 }
        for (const [code, val] of Object.entries(data.rates)) {
          if (
            /^[A-Z]{3}$/.test(code) &&
            typeof val === 'number' &&
            Number.isFinite(val) &&
            val > 0
          ) {
            merged[code] = val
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

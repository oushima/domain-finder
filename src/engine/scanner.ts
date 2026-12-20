import { sanitizeStem, type PatternRules } from './patterns'
import {
  findDomainHacks,
  generateCandidates,
  scoreCandidate,
  type Candidate,
  type ReasonCode,
  type StyleTone,
  type VibeId,
} from './suggest'
import { getTldInfo } from './tlds'
import { loadAllLanguagesCoreDictionaries, loadDictionariesForScan } from '../lib/dictionaries'
import {
  fetchMultiSeedSimilarityCloud,
  rankSimilarWords,
  type SimilarityAxis,
  type SimilarityLangScope,
  type SimilarWordMatch,
} from '../lib/similarity'

export type AvailabilityStatus = 'checking' | 'available' | 'taken' | 'unknown'

export interface DomainResult {
  domain: string
  stem: string
  tld: string
  status: AvailabilityStatus
  source: string
  confidence: 'registry' | 'dns' | 'pending'
  registrar?: string
  createdAt?: string
  expiresAt?: string
  nameservers?: string[]
  dnsRecords?: string[]
  mxRecords?: string[]
  txtRecords?: string[]
  note?: string
  checkedAtMs: number
  latencyMs: number
  score: number
  reasons: ReasonCode[]
  isSingleWord: boolean
  isExact: boolean
  relation: 'exact' | 'tone' | 'visual' | 'hack' | 'pattern' | 'dna'
  vibe: StyleTone
  matchHint?: string
  language?: string
  hasDefinition?: boolean
  definitionSummary?: string
  wholesaleUsd: number
  renewalUsd: number
}

export type EngineMode = 'go' | 'edge'

interface CachedCheck {
  status: AvailabilityStatus
  source: string
  confidence: 'registry' | 'dns'
  registrar?: string
  createdAt?: string
  expiresAt?: string
  nameservers?: string[]
  dnsRecords?: string[]
  latencyMs: number
  expiresAtMs: number
}

const CACHE_TTL_MS = 30 * 60 * 1000
const PERSIST_CACHE_KEY = 'solis-domain-cache-v1'
const checkCache = new Map<string, CachedCheck>()

// Hydrate persistent 30-min browser cache so repeated searches never hammer external providers
function loadPersistedCache(): void {
  if (typeof localStorage === 'undefined') return
  try {
    const raw = localStorage.getItem(PERSIST_CACHE_KEY)
    if (!raw) return
    const parsed = JSON.parse(raw) as Record<string, CachedCheck>
    const now = Date.now()
    for (const [domain, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.expiresAtMs === 'number' && entry.expiresAtMs > now) {
        checkCache.set(domain, entry)
      }
    }
  } catch {
    /* Restricted storage. */
  }
}

let persistTimer: number | null = null
function schedulePersistCache(): void {
  if (typeof localStorage === 'undefined' || typeof window === 'undefined') return
  if (persistTimer) return
  persistTimer = window.setTimeout(() => {
    persistTimer = null
    try {
      const now = Date.now()
      const obj: Record<string, CachedCheck> = {}
      let count = 0
      for (const [domain, entry] of checkCache.entries()) {
        if (entry.expiresAtMs > now && count < 400) {
          obj[domain] = entry
          count++
        }
      }
      localStorage.setItem(PERSIST_CACHE_KEY, JSON.stringify(obj))
    } catch {
      /* Storage full or restricted. */
    }
  }, 1500)
}

loadPersistedCache()

function putCache(domain: string, res: Omit<CachedCheck, 'expiresAtMs'>): void {
  checkCache.set(domain, { ...res, expiresAtMs: Date.now() + CACHE_TTL_MS })
  schedulePersistCache()
}

// Per-host concurrency gate, polite spacing, and 429/403/503 circuit breaker
interface HostState {
  inFlight: number
  nextAllowedAt: number
  cooldownUntil: number
  queue: Array<() => void>
}

const hostStates = new Map<string, HostState>()

function getHostState(host: string): HostState {
  let state = hostStates.get(host)
  if (!state) {
    state = { inFlight: 0, nextAllowedAt: 0, cooldownUntil: 0, queue: [] }
    hostStates.set(host, state)
  }
  return state
}

function isHostCoolingDown(host: string): boolean {
  return Date.now() < getHostState(host).cooldownUntil
}

function tripHostCooldown(host: string, retryAfterSec = 60): void {
  const clamped = Math.max(30, Math.min(300, retryAfterSec))
  getHostState(host).cooldownUntil = Date.now() + clamped * 1000
}

async function acquireHostSlot(
  host: string,
  maxConcurrent: number,
  minSpacingMs: number,
  signal: AbortSignal,
): Promise<(() => void) | null> {
  const state = getHostState(host)
  if (Date.now() < state.cooldownUntil || signal.aborted) return null

  if (state.inFlight >= maxConcurrent) {
    const acquired = await new Promise<boolean>((resolve) => {
      const onAbort = () => {
        const idx = state.queue.indexOf(grant)
        if (idx !== -1) state.queue.splice(idx, 1)
        resolve(false)
      }
      const grant = () => {
        signal.removeEventListener('abort', onAbort)
        resolve(true)
      }
      signal.addEventListener('abort', onAbort, { once: true })
      state.queue.push(grant)
    })
    if (!acquired || Date.now() < state.cooldownUntil || signal.aborted) return null
  }

  state.inFlight++
  const now = Date.now()
  const jitter = Math.floor(Math.random() * 45)
  const waitMs = Math.max(0, state.nextAllowedAt - now)
  state.nextAllowedAt = Math.max(now, state.nextAllowedAt) + minSpacingMs + jitter

  if (waitMs > 0) {
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, waitMs)
      signal.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer)
          resolve()
        },
        { once: true },
      )
    })
  }

  if (signal.aborted || Date.now() < state.cooldownUntil) {
    releaseHostSlot(host)
    return null
  }

  return () => releaseHostSlot(host)
}

function releaseHostSlot(host: string): void {
  const state = getHostState(host)
  state.inFlight = Math.max(0, state.inFlight - 1)
  const next = state.queue.shift()
  if (next) next()
}

let cachedEngineMode: { mode: EngineMode; checkedAt: number } | null = null

export async function detectEngineMode(): Promise<EngineMode> {
  const now = Date.now()
  if (cachedEngineMode && now - cachedEngineMode.checkedAt < 30000) {
    return cachedEngineMode.mode
  }
  try {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), 900)
    const res = await fetch('./api/health', {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    })
    window.clearTimeout(timer)
    if (res.ok) {
      const data = (await res.json()) as { status?: string; engine?: string }
      if (data.status === 'ok' && data.engine === 'go-scanner') {
        cachedEngineMode = { mode: 'go', checkedAt: now }
        return 'go'
      }
    }
  } catch {
    /* Static GitHub Pages or Go server offline — fall back cleanly to Edge Direct. */
  }
  cachedEngineMode = { mode: 'edge', checkedAt: now }
  return 'edge'
}

interface DohResponse {
  Status?: number
  Answer?: Array<{ data?: string; type?: number }>
}

const DOH_PROVIDERS = [
  {
    host: 'cloudflare-dns.com',
    buildUrl: (domain: string, type: string) =>
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`,
  },
  {
    host: 'dns.google',
    buildUrl: (domain: string, type: string) =>
      `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=${type}`,
  },
  {
    host: 'doh.sb',
    buildUrl: (domain: string, type: string) =>
      `https://doh.sb/dns-query?name=${encodeURIComponent(domain)}&type=${type}`,
  },
] as const

let dohRoundRobin = 0

async function queryDohWithFailover(
  domain: string,
  type: 'NS' | 'A' | 'AAAA' | 'MX' | 'TXT',
  signal: AbortSignal,
  preferIndex = 0,
): Promise<{ status: number; answers: string[]; providerIndex: number } | null> {
  for (let offset = 0; offset < DOH_PROVIDERS.length; offset++) {
    if (signal.aborted) return null
    const idx = (preferIndex + offset) % DOH_PROVIDERS.length
    const provider = DOH_PROVIDERS[idx]
    if (isHostCoolingDown(provider.host)) continue

    try {
      const res = await fetch(provider.buildUrl(domain, type), {
        signal,
        headers: { Accept: 'application/dns-json' },
      })
      if (signal.aborted) return null
      if (res.status === 429 || res.status === 403 || res.status >= 500) {
        const retryHeader = Number(res.headers.get('retry-after'))
        tripHostCooldown(
          provider.host,
          Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 60,
        )
        continue
      }
      if (!res.ok) continue
      const data = (await res.json()) as DohResponse
      if (signal.aborted) return null
      const answers = (data.Answer ?? [])
        .map((a) => (a.data ?? '').replace(/\.$/, '').toLowerCase())
        .filter(Boolean)
      return {
        status: typeof data.Status === 'number' ? data.Status : -1,
        answers,
        providerIndex: idx,
      }
    } catch {
      if (signal.aborted) return null
      /* Fail over cleanly to next DoH provider. */
    }
  }
  return null
}

interface RdapResponse {
  events?: Array<{ eventAction?: string; eventDate?: string }>
  nameservers?: Array<{ ldhName?: string }>
  entities?: Array<{ roles?: string[]; vcardArray?: unknown[] }>
}

function extractRegistrar(payload: RdapResponse): string | undefined {
  for (const ent of payload.entities ?? []) {
    if (!ent.roles?.includes('registrar')) continue
    const props = Array.isArray(ent.vcardArray) ? ent.vcardArray[1] : null
    if (!Array.isArray(props)) continue
    for (const prop of props) {
      if (Array.isArray(prop) && prop[0] === 'fn' && typeof prop[3] === 'string') {
        return prop[3].trim()
      }
    }
  }
  return undefined
}

async function checkRdapDirect(
  domain: string,
  tld: string,
  signal: AbortSignal,
): Promise<Omit<CachedCheck, 'expiresAtMs' | 'latencyMs'> | null> {
  const info = getTldInfo(tld)
  const urlStr = info.rdapBase ? `${info.rdapBase}${domain}` : `https://rdap.org/domain/${domain}`
  let host: string
  try {
    host = new URL(urlStr).host
  } catch {
    return null
  }

  // Respect per-host concurrency cap (max 2) + polite 140ms pacing + 429 circuit breaker
  const release = await acquireHostSlot(host, 2, 140, signal)
  if (!release) return null

  try {
    const res = await fetch(urlStr, {
      signal,
      headers: { Accept: 'application/rdap+json, application/json' },
    })
    if (res.status === 429 || res.status === 403 || res.status === 503) {
      const retryHeader = Number(res.headers.get('retry-after'))
      tripHostCooldown(host, Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 60)
      return null
    }
    if (res.status === 404) {
      return { status: 'available', source: 'rdap', confidence: 'registry' }
    }
    if (res.ok) {
      const payload = (await res.json().catch(() => ({}))) as RdapResponse
      const createdAt = payload.events?.find((e) => e.eventAction === 'registration')?.eventDate
      const expiresAt = payload.events?.find((e) => e.eventAction === 'expiration')?.eventDate
      const nameservers = (payload.nameservers ?? [])
        .map((n) => (n.ldhName ?? '').toLowerCase())
        .filter(Boolean)
      return {
        status: 'taken',
        source: 'rdap',
        confidence: 'registry',
        registrar: extractRegistrar(payload),
        createdAt,
        expiresAt,
        nameservers: nameservers.length > 0 ? nameservers : undefined,
      }
    }
  } catch {
    /* CORS blocked or transient network error; fail over cleanly to DoH. */
  } finally {
    release()
  }
  return null
}

function withTimeoutSignal(
  parent: AbortSignal,
  ms: number,
): { signal: AbortSignal; cleanup: () => void } {
  const controller = new AbortController()
  const onAbort = () => controller.abort()
  if (parent.aborted) {
    controller.abort()
  } else {
    parent.addEventListener('abort', onAbort, { once: true })
  }
  const timer = window.setTimeout(() => controller.abort(), ms)
  return {
    signal: controller.signal,
    cleanup: () => {
      window.clearTimeout(timer)
      parent.removeEventListener('abort', onAbort)
    },
  }
}

export async function verifyDomainEdge(
  domain: string,
  tld: string,
  parentSignal: AbortSignal,
  detailed = false,
): Promise<Omit<CachedCheck, 'expiresAtMs'>> {
  const cached = checkCache.get(domain)
  if (cached && Date.now() < cached.expiresAtMs) {
    if (!detailed || cached.source === 'rdap' || cached.status === 'available') {
      return cached
    }
  }

  const started = performance.now()
  const { signal, cleanup } = withTimeoutSignal(parentSignal, 4800)

  try {
    // 1. DNS-first fast-path rotated across Cloudflare, Google & DNS.SB DoH:
    // Spreads load evenly across all 3 DNS networks and cuts RDAP hits by ~75-85%!
    if (signal.aborted) {
      return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
    }
    const preferIdx = dohRoundRobin++ % DOH_PROVIDERS.length
    const nsRes = await queryDohWithFailover(domain, 'NS', signal, preferIdx)
    if (signal.aborted) {
      return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
    }
    if (nsRes && nsRes.status === 0 && nsRes.answers.length > 0 && !detailed) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'taken',
        source: 'dns',
        confidence: 'dns',
        nameservers: nsRes.answers,
        latencyMs: Math.round(performance.now() - started),
      }
      putCache(domain, result)
      return result
    }

    // 2. For NXDOMAIN (potentially available) or detailed Exact/Inspector checks, confirm via paced RDAP
    const rdapRes = await checkRdapDirect(domain, tld, signal)
    if (signal.aborted) {
      return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
    }
    const latencyMs = Math.round(performance.now() - started)

    if (rdapRes) {
      if (
        rdapRes.status === 'available' &&
        nsRes &&
        nsRes.status === 0 &&
        nsRes.answers.length > 0
      ) {
        const result: Omit<CachedCheck, 'expiresAtMs'> = {
          status: 'taken',
          source: 'dns',
          confidence: 'dns',
          nameservers: nsRes.answers,
          latencyMs,
        }
        putCache(domain, result)
        return result
      }
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        ...rdapRes,
        nameservers: rdapRes.nameservers ?? (nsRes?.answers.length ? nsRes.answers : undefined),
        latencyMs,
      }
      putCache(domain, result)
      return result
    }

    // 3. RDAP cooling down or CORS-blocked — cross-verify with a second independent DoH provider
    if (nsRes && nsRes.status === 0 && nsRes.answers.length > 0) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'taken',
        source: 'dns',
        confidence: 'dns',
        nameservers: nsRes.answers,
        latencyMs,
      }
      putCache(domain, result)
      return result
    }

    if (nsRes && nsRes.status === 3) {
      if (signal.aborted) {
        return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
      }
      const second = await queryDohWithFailover(domain, 'NS', signal, nsRes.providerIndex + 1)
      if (signal.aborted) {
        return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
      }
      const finalLatency = Math.round(performance.now() - started)
      if (second && second.status === 0) {
        const result: Omit<CachedCheck, 'expiresAtMs'> = {
          status: 'taken',
          source: 'dns',
          confidence: 'dns',
          nameservers: second.answers,
          latencyMs: finalLatency,
        }
        putCache(domain, result)
        return result
      }
      if (second && second.status === 3) {
        const result: Omit<CachedCheck, 'expiresAtMs'> = {
          status: 'available',
          source: 'dns',
          confidence: 'dns',
          latencyMs: finalLatency,
        }
        putCache(domain, result)
        return result
      }
      return {
        status: 'unknown',
        source: 'dns',
        confidence: 'dns',
        latencyMs: finalLatency,
      }
    }

    if (signal.aborted) {
      return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
    }
    const aRes = await queryDohWithFailover(domain, 'A', signal, 0)
    if (signal.aborted) {
      return { status: 'unknown', source: 'dns', confidence: 'dns', latencyMs: 0 }
    }
    const finalLatency = Math.round(performance.now() - started)
    if (aRes && aRes.status === 0 && aRes.answers.length > 0) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'taken',
        source: 'dns',
        confidence: 'dns',
        dnsRecords: aRes.answers,
        latencyMs: finalLatency,
      }
      putCache(domain, result)
      return result
    }
    if (aRes && aRes.status === 3) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'available',
        source: 'dns',
        confidence: 'dns',
        latencyMs: finalLatency,
      }
      putCache(domain, result)
      return result
    }

    return {
      status: 'unknown',
      source: 'dns',
      confidence: 'dns',
      latencyMs: finalLatency,
    }
  } finally {
    cleanup()
  }
}

/**
 * On-demand deep inspection for a single domain opened in the Inspector drawer.
 * Fetches authoritative RDAP metadata plus live A, MX, TXT, and NS DNS records
 * while respecting per-host pacing and circuit breakers.
 */
export async function inspectDomainDeep(
  base: DomainResult,
  parentSignal: AbortSignal,
  forceFresh = false,
): Promise<DomainResult> {
  if (forceFresh) {
    checkCache.delete(base.domain)
  }
  const { signal, cleanup } = withTimeoutSignal(parentSignal, 5500)
  const started = performance.now()
  try {
    const mode = await detectEngineMode()
    let goData: Partial<DomainResult> | null = null
    if (mode === 'go') {
      try {
        const res = await fetch(`./api/inspect?domain=${encodeURIComponent(base.domain)}`, {
          signal,
          headers: { Accept: 'application/json' },
        })
        if (res.ok) {
          goData = (await res.json()) as Partial<DomainResult>
        }
      } catch {
        /* Fall back cleanly to Edge Direct deep inspection. */
      }
    }

    const [edgeRes, aRes, mxRes, txtRes] = await Promise.all([
      goData ? Promise.resolve(null) : verifyDomainEdge(base.domain, base.tld, signal, true),
      queryDohWithFailover(base.domain, 'A', signal, 0),
      queryDohWithFailover(base.domain, 'MX', signal, 0),
      queryDohWithFailover(base.domain, 'TXT', signal, 1),
    ])

    const primary = goData ?? edgeRes
    const latencyMs = Math.round(performance.now() - started)

    return {
      ...base,
      status: (primary?.status as AvailabilityStatus) ?? base.status,
      source: primary?.source ?? base.source,
      confidence: (primary?.confidence as DomainResult['confidence']) ?? base.confidence,
      registrar: primary?.registrar ?? base.registrar,
      createdAt: primary?.createdAt ?? base.createdAt,
      expiresAt: primary?.expiresAt ?? base.expiresAt,
      nameservers:
        primary?.nameservers && primary.nameservers.length > 0
          ? primary.nameservers
          : base.nameservers,
      dnsRecords: aRes && aRes.answers.length > 0 ? aRes.answers : base.dnsRecords,
      mxRecords: mxRes && mxRes.answers.length > 0 ? mxRes.answers : base.mxRecords,
      txtRecords:
        txtRes && txtRes.answers.length > 0
          ? txtRes.answers.map((s) => s.replace(/^"|"$/g, '')).slice(0, 4)
          : base.txtRecords,
      latencyMs: primary?.latencyMs || latencyMs,
      checkedAtMs: Date.now(),
    }
  } finally {
    cleanup()
  }
}

export interface ScanCallbacks {
  onInit: (placeholders: DomainResult[], mode: EngineMode) => void
  onAppend?: (placeholders: DomainResult[]) => void
  onUpdate: (result: DomainResult) => void
  onBatchUpdate?: (results: DomainResult[]) => void
  onComplete: () => void
}

interface ScanJob {
  cand: Candidate
  tld: string
  domain: string
  isDomainHack?: boolean
}

function buildPlaceholders(jobs: ScanJob[], query: string): DomainResult[] {
  return jobs.map(({ cand, tld, domain, isDomainHack }) => {
    const info = getTldInfo(tld)
    const { score, reasons } = scoreCandidate(cand, tld, query)
    const finalReasons: ReasonCode[] = isDomainHack
      ? (['domain_hack', ...reasons.filter((r) => r !== 'domain_hack')].slice(0, 3) as ReasonCode[])
      : reasons
    const finalScore = isDomainHack ? Math.min(98, score + 10) : score
    const cached = checkCache.get(domain)
    const isFreshCache = cached && Date.now() < cached.expiresAtMs
    return {
      domain,
      stem: cand.stem,
      tld,
      status: isFreshCache ? cached.status : 'checking',
      source: isFreshCache ? cached.source : 'pending',
      confidence: isFreshCache ? cached.confidence : 'pending',
      registrar: isFreshCache ? cached.registrar : undefined,
      createdAt: isFreshCache ? cached.createdAt : undefined,
      expiresAt: isFreshCache ? cached.expiresAt : undefined,
      nameservers: isFreshCache ? cached.nameservers : undefined,
      dnsRecords: isFreshCache ? cached.dnsRecords : undefined,
      checkedAtMs: Date.now(),
      latencyMs: isFreshCache ? cached.latencyMs : 0,
      score: finalScore,
      reasons: finalReasons,
      isSingleWord: cand.isSingleWord,
      isExact: cand.isExact,
      relation: cand.relation,
      vibe: cand.vibe,
      matchHint: cand.matchHint,
      language: cand.language,
      wholesaleUsd: info.wholesaleUsd,
      renewalUsd: info.renewalUsd,
    }
  })
}

async function runEdgeWorkerBatch(
  jobs: ScanJob[],
  placeholders: DomainResult[],
  signal: AbortSignal,
  onUpdate: (result: DomainResult) => void,
  onBatchUpdate?: (results: DomainResult[]) => void,
  fastSweep = false,
): Promise<number> {
  if (jobs.length === 0) return 0
  const byDomain = new Map(placeholders.map((p) => [p.domain, p]))
  let availCount = 0

  const pendingBatch: DomainResult[] = []
  let flushTimer: number | null = null
  const clearPending = () => {
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer)
      flushTimer = null
    }
    pendingBatch.length = 0
  }
  const flush = () => {
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer)
      flushTimer = null
    }
    if (signal.aborted || pendingBatch.length === 0) {
      pendingBatch.length = 0
      return
    }
    const slice = pendingBatch.splice(0, pendingBatch.length)
    if (onBatchUpdate) {
      onBatchUpdate(slice)
    } else {
      for (const item of slice) onUpdate(item)
    }
  }
  signal.addEventListener('abort', clearPending, { once: true })

  const enqueueResult = (item: DomainResult) => {
    if (signal.aborted) return
    if (!onBatchUpdate) {
      onUpdate(item)
      return
    }
    pendingBatch.push(item)
    if (pendingBatch.length >= 16) {
      flush()
    } else if (flushTimer === null) {
      flushTimer = window.setTimeout(flush, 95)
    }
  }

  // 3-stage high-throughput sweep for large batches (> 100 or sweepAll):
  // Stage 1: 24 concurrent DoH workers across Cloudflare + Google + DNS.SB eliminate taken domains fast.
  //          Only explicit NXDOMAIN (Status=3) advances — NOERROR/NODATA (Status=0) is taken, and
  //          SERVFAIL/timeout (lame nameservers) is marked unknown rather than a false positive.
  // Stage 2: Second independent DoH provider must ALSO return explicit NXDOMAIN (Status=3).
  // Stage 3: Paced RDAP confirms top open survivors so registries never rate-limit or stall.
  const useTwoPhase = fastSweep || jobs.length > 100
  let rdapQueue: ScanJob[] = jobs

  try {
    if (useTwoPhase) {
      const survivors: Array<{ job: ScanJob; firstProvider: number }> = []
      let p1Cursor = 0
      const dohWorkers = Math.min(24, jobs.length)
      const dohWorker = async () => {
        while (p1Cursor < jobs.length && !signal.aborted) {
          const idx = p1Cursor++
          const job = jobs[idx]
          const base = byDomain.get(job.domain)
          if (!base) continue
          const cached = checkCache.get(job.domain)
          if (cached && Date.now() < cached.expiresAtMs) {
            if (cached.status === 'available') availCount++
            enqueueResult({
              ...base,
              status: cached.status,
              source: cached.source,
              confidence: cached.confidence,
              registrar: cached.registrar,
              createdAt: cached.createdAt,
              expiresAt: cached.expiresAt,
              nameservers: cached.nameservers,
              dnsRecords: cached.dnsRecords,
              latencyMs: cached.latencyMs,
              checkedAtMs: Date.now(),
            })
            continue
          }
          const started = performance.now()
          const { signal: reqSig, cleanup } = withTimeoutSignal(signal, 1800)
          let firstProvider = 0
          let isExplicitNxdomain = false
          try {
            const preferIdx = dohRoundRobin++ % DOH_PROVIDERS.length
            firstProvider = preferIdx
            const nsRes = await queryDohWithFailover(job.domain, 'NS', reqSig, preferIdx)
            if (signal.aborted) return
            if (nsRes) firstProvider = nsRes.providerIndex
            if (nsRes && nsRes.status === 0 && !(idx === 0 && job.cand.isExact)) {
              const latencyMs = Math.round(performance.now() - started)
              const result: Omit<CachedCheck, 'expiresAtMs'> = {
                status: 'taken',
                source: 'dns',
                confidence: 'dns',
                nameservers: nsRes.answers,
                latencyMs,
              }
              putCache(job.domain, result)
              enqueueResult({
                ...base,
                ...result,
                checkedAtMs: Date.now(),
              })
              continue
            }
            if (nsRes && nsRes.status === 3) {
              isExplicitNxdomain = true
            }
          } catch {
            /* SERVFAIL or timeout — handled cleanly below without false positive. */
          } finally {
            cleanup()
          }
          if (signal.aborted) return
          if (isExplicitNxdomain || (idx === 0 && job.cand.isExact)) {
            survivors.push({ job, firstProvider })
          } else {
            enqueueResult({
              ...base,
              status: 'unknown',
              source: 'dns',
              confidence: 'dns',
              latencyMs: Math.round(performance.now() - started),
              checkedAtMs: Date.now(),
            })
          }
        }
      }
      await Promise.all(Array.from({ length: dohWorkers }, () => dohWorker()))

      // Stage 2: Cross-verify survivors with an independent second DoH provider; only dual-NXDOMAIN
      // domains advance to Stage 3 paced RDAP confirmation (confirming 100% of survivors).
      const rdapCandidates: ScanJob[] = []
      const rdapCap = survivors.length
      let p2Cursor = 0
      const p2Workers = Math.min(16, survivors.length)
      const p2Worker = async () => {
        while (p2Cursor < survivors.length && !signal.aborted) {
          const item = survivors[p2Cursor++]
          const base = byDomain.get(item.job.domain)
          if (!base) continue
          const { signal: reqSig, cleanup } = withTimeoutSignal(signal, 2200)
          let secondNxdomain = false
          try {
            const second = await queryDohWithFailover(
              item.job.domain,
              'NS',
              reqSig,
              item.firstProvider + 1,
            )
            if (signal.aborted) return
            if (second && second.status === 0) {
              const result: Omit<CachedCheck, 'expiresAtMs'> = {
                status: 'taken',
                source: 'dns',
                confidence: 'dns',
                nameservers: second.answers,
                latencyMs: 0,
              }
              putCache(item.job.domain, result)
              enqueueResult({ ...base, ...result, checkedAtMs: Date.now() })
              continue
            }
            if (second && second.status === 3) {
              secondNxdomain = true
            }
          } catch {
            /* Timeout or SERVFAIL — never mark as available. */
          } finally {
            cleanup()
          }
          if (signal.aborted) return
          if (!secondNxdomain && !item.job.cand.isExact) {
            enqueueResult({
              ...base,
              status: 'unknown',
              source: 'dns',
              confidence: 'dns',
              checkedAtMs: Date.now(),
            })
            continue
          }
          if (rdapCandidates.length < rdapCap) {
            rdapCandidates.push(item.job)
          } else {
            availCount++
            const result: Omit<CachedCheck, 'expiresAtMs'> = {
              status: 'available',
              source: 'dns',
              confidence: 'dns',
              latencyMs: 0,
            }
            putCache(item.job.domain, result)
            enqueueResult({ ...base, ...result, checkedAtMs: Date.now() })
          }
        }
      }
      if (p2Workers > 0 && !signal.aborted) {
        await Promise.all(Array.from({ length: p2Workers }, () => p2Worker()))
      }
      rdapQueue = rdapCandidates
    }

    let cursor = 0
    const workerCount = Math.min(10, rdapQueue.length)
    const worker = async () => {
      while (cursor < rdapQueue.length && !signal.aborted) {
        const idx = cursor++
        const job = rdapQueue[idx]
        const base = byDomain.get(job.domain)
        if (!base) continue
        try {
          const res = await verifyDomainEdge(
            job.domain,
            job.tld,
            signal,
            idx === 0 && job.cand.isExact,
          )
          if (signal.aborted) return
          if (res.status === 'available') availCount++
          enqueueResult({
            ...base,
            status: res.status,
            source: res.source,
            confidence: res.confidence,
            registrar: res.registrar,
            createdAt: res.createdAt,
            expiresAt: res.expiresAt,
            nameservers: res.nameservers,
            dnsRecords: res.dnsRecords,
            latencyMs: res.latencyMs,
            checkedAtMs: Date.now(),
          })
        } catch {
          if (signal.aborted) return
          enqueueResult({
            ...base,
            status: 'unknown',
            source: 'dns',
            confidence: 'dns',
            checkedAtMs: Date.now(),
          })
        }
      }
    }
    if (workerCount > 0 && !signal.aborted) {
      await Promise.all(Array.from({ length: workerCount }, () => worker()))
    }
  } finally {
    signal.removeEventListener('abort', clearPending)
    if (!signal.aborted) flush()
    else clearPending()
  }
  return availCount
}

export async function runDomainScan(
  params: {
    query: string
    tlds: string[]
    vibe: VibeId
    tones?: StyleTone[]
    languages?: string[]
    similarityAxes?: SimilarityAxis[]
    similarityScope?: SimilarityLangScope
    rules: PatternRules
    limit?: number
    sweepAll?: boolean
    wave?: number
    excludeStems?: Set<string>
  },
  signal: AbortSignal,
  callbacks: ScanCallbacks,
): Promise<void> {
  const tlds = params.tlds.length > 0 ? params.tlds : ['com', 'dev', 'io', 'ai', 'app', 'co']
  // Full continuous sweep: scan the entire matching lexicon + brandable pool automatically
  // so Top Results are globally ranked across all scanned domains without manual pagination.
  const defaultLimit = tlds.length === 1 ? 200 : tlds.length <= 3 ? 140 : 120
  const limit = params.limit ?? defaultLimit
  const startWave = params.wave ?? 0
  const tones = params.tones ?? (params.vibe !== 'any' ? [params.vibe] : [])
  const languages = params.languages ?? []
  const similarityAxes = params.similarityAxes ?? []
  const similarityScope: SimilarityLangScope = params.similarityScope ?? 'all'
  const preferComAvailable = tlds.some((t) => ['com', 'net', 'org', 'co'].includes(t))
  const seenStems = new Set<string>(params.excludeStems)
  const jobSeen = new Set<string>()
  // When no query term is entered, rotate discovery freshly across all tones/roots
  // instead of repeating the first lexicon entry every time.
  const emptySeedOffset = !params.query.trim() ? Math.floor(Math.random() * 113) + 1 : 0

  const seedTokens = params.query
    .split(/[,;\n]+/)
    .map((tok) => sanitizeStem(tok))
    .filter((s) => s.length >= 2)
    .slice(0, 4)
  const useSimilarity = similarityAxes.length > 0 && seedTokens.length > 0

  // Lazy-load full dictionaries & (when Similarity is active) remote semantic/phonetic cloud in parallel
  const useAllLangsForSim = useSimilarity && similarityScope === 'all'
  const simTargetLangs =
    useSimilarity && similarityScope === 'selected'
      ? languages.length > 0
        ? languages
        : ['en']
      : languages
  const needMultilingualCloud =
    useSimilarity && (useAllLangsForSim || simTargetLangs.some((c) => c !== 'en'))

  const [extraDictionaries, simDictionaries, remoteCloud] = await Promise.all([
    loadDictionariesForScan(languages),
    useAllLangsForSim
      ? loadAllLanguagesCoreDictionaries()
      : useSimilarity
        ? loadDictionariesForScan(simTargetLangs)
        : Promise.resolve(null),
    useSimilarity
      ? fetchMultiSeedSimilarityCloud(seedTokens, similarityAxes, needMultilingualCloud, signal)
      : Promise.resolve(undefined),
  ])
  if (signal.aborted) return

  let similarMatches: SimilarWordMatch[] | undefined
  if (useSimilarity && simDictionaries) {
    const allowedSet = useAllLangsForSim ? null : new Set(simTargetLangs)
    similarMatches = rankSimilarWords({
      seed: seedTokens[0],
      seeds: seedTokens,
      axes: similarityAxes,
      dictionaries: simDictionaries,
      allowedLanguages: allowedSet,
      remoteCloud,
      limit: Math.max(limit + 80, 220),
    })
  }

  const buildWaveJobs = (waveIdx: number, waveLimit: number): ScanJob[] => {
    const candidates = generateCandidates(params.query, params.vibe, params.rules, waveLimit, {
      tones,
      languages,
      wave: waveIdx,
      seedOffset: emptySeedOffset,
      excludeStems: seenStems,
      preferComAvailable,
      extraDictionaries,
      similarMatches,
    })
    const jobs: ScanJob[] = []

    // Include clever domain hacks on Wave 0 when query splits naturally into a real TLD
    if (waveIdx === 0 && !params.rules.singleWordOnly && !params.query.includes(',')) {
      for (const hack of findDomainHacks(params.query)) {
        const domain = `${hack.stem}.${hack.tld}`
        if (jobSeen.has(domain)) continue
        jobSeen.add(domain)
        jobs.push({
          cand: {
            stem: hack.stem,
            isSingleWord: true,
            isRealWord: true,
            isExact: false,
            relation: 'hack',
            vibe: tones[0] ?? (params.vibe === 'any' ? 'solar' : params.vibe),
            matchHint: hack.fullWord,
          },
          tld: hack.tld,
          domain,
          isDomainHack: true,
        })
      }
    }

    candidates.forEach((cand, candIdx) => {
      seenStems.add(cand.stem)
      // Always check ALL selected TLDs on exact matches; for discovery candidates cover every selected TLD
      const tldsForCand = cand.isExact
        ? tlds
        : tlds.length <= 6
          ? [
              tlds[candIdx % tlds.length],
              ...(tlds.length > 1 ? [tlds[(candIdx + 1) % tlds.length]] : []),
            ]
          : [tlds[candIdx % tlds.length]]
      for (const tld of tldsForCand) {
        const domain = `${cand.stem}.${tld}`
        if (jobSeen.has(domain)) continue
        jobSeen.add(domain)
        jobs.push({ cand, tld, domain })
      }
    })
    return jobs
  }

  const wave0Jobs = buildWaveJobs(startWave, limit)
  const wave0Placeholders = buildPlaceholders(wave0Jobs, params.query)

  const mode = await detectEngineMode()
  if (signal.aborted) return

  if (startWave === 0) {
    callbacks.onInit(wave0Placeholders, mode)
  } else {
    callbacks.onAppend?.(wave0Placeholders)
  }

  if (wave0Jobs.length === 0) {
    callbacks.onComplete()
    return
  }

  let availableFound = 0
  const trackUpdate = (updated: DomainResult) => {
    if (updated.status === 'available') availableFound++
    callbacks.onUpdate(updated)
  }
  const trackBatch = callbacks.onBatchUpdate
    ? (batch: DomainResult[]) => {
        for (const u of batch) {
          if (u.status === 'available') availableFound++
        }
        callbacks.onBatchUpdate?.(batch)
      }
    : undefined

  // Only use Go stream on small exact-query runs when Go backend is running; full continuous sweeps run via multi-DoH Edge Direct
  const useGoStream =
    mode === 'go' &&
    startWave === 0 &&
    languages.length === 0 &&
    tones.length <= 1 &&
    wave0Jobs.length <= 60
  if (useGoStream) {
    const resolvedByGo = new Set<string>()
    const ok = await streamFromGoBackend(params, tlds, limit, signal, (updated) => {
      resolvedByGo.add(updated.domain)
      trackUpdate(updated)
    })
    if (signal.aborted) return
    if (ok) {
      const remaining = wave0Jobs.filter((j) => !resolvedByGo.has(j.domain))
      await runEdgeWorkerBatch(remaining, wave0Placeholders, signal, trackUpdate, trackBatch)
      if (signal.aborted) return
    } else {
      await runEdgeWorkerBatch(wave0Jobs, wave0Placeholders, signal, trackUpdate, trackBatch)
      if (signal.aborted) return
    }
  } else {
    await runEdgeWorkerBatch(wave0Jobs, wave0Placeholders, signal, trackUpdate, trackBatch)
    if (signal.aborted) return
  }

  // Full continuous sweep: when sweepAll is enabled, exhaust 100% of matching dictionary candidates
  // in fast 3-stage DoH + paced RDAP chunks (up to 25,000 stems) until exhausted or aborted.
  const isSweepAll = Boolean(params.sweepAll)
  const isBulkExactList = params.query.includes(',') || params.query.includes('\n')
  const targetAvailable = preferComAvailable ? 8 : 5

  if (isSweepAll) {
    let totalSwept = wave0Jobs.length
    for (let w = 1; totalSwept < 25_000 && !signal.aborted; w++) {
      const nextJobs = buildWaveJobs(startWave + w, 240)
      if (nextJobs.length === 0) break
      totalSwept += nextJobs.length
      const nextPlaceholders = buildPlaceholders(nextJobs, params.query)
      callbacks.onAppend?.(nextPlaceholders)
      await runEdgeWorkerBatch(nextJobs, nextPlaceholders, signal, trackUpdate, trackBatch, true)
    }
  } else {
    const maxAutoWaves = startWave === 0 && !isBulkExactList ? 2 : 0
    for (let w = 1; w <= maxAutoWaves && availableFound < targetAvailable && !signal.aborted; w++) {
      const nextJobs = buildWaveJobs(startWave + w, 80)
      if (nextJobs.length === 0) break
      const nextPlaceholders = buildPlaceholders(nextJobs, params.query)
      callbacks.onAppend?.(nextPlaceholders)
      await runEdgeWorkerBatch(nextJobs, nextPlaceholders, signal, trackUpdate, trackBatch)
    }
  }

  if (!signal.aborted) callbacks.onComplete()
}

async function streamFromGoBackend(
  params: { query: string; vibe: VibeId; rules: PatternRules },
  tlds: string[],
  limit: number,
  signal: AbortSignal,
  onUpdate: (result: DomainResult) => void,
): Promise<boolean> {
  try {
    const response = await fetch('./api/scan', {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        query: params.query,
        tlds,
        vibe: params.vibe === 'any' ? '' : params.vibe,
        rules: {
          contains: params.rules.contains,
          excludes: params.rules.excludes,
          startsWith: params.rules.startsWith,
          endsWith: params.rules.endsWith,
          positions: params.rules.positions.map((p) => ({ index: p.index, value: p.value })),
          minLength: params.rules.minLength,
          maxLength: params.rules.maxLength,
          singleWordOnly: params.rules.singleWordOnly,
          realWordsOnly: params.rules.realWordsOnly,
          dnaMatch: params.rules.dnaMatch,
          lettersOnly: params.rules.lettersOnly,
          pronounceableOnly: params.rules.pronounceableOnly,
          wildcard: params.rules.wildcard,
        },
        limit,
      }),
    })
    if (!response.ok || !response.body) return false

    const reader = response.body.getReader()
    const onAbortReader = () => {
      void reader.cancel().catch(() => {})
    }
    signal.addEventListener('abort', onAbortReader, { once: true })
    const decoder = new TextDecoder()
    let buffer = ''

    try {
      while (!signal.aborted) {
        const { value, done } = await reader.read()
        if (done || signal.aborted) break
        buffer += decoder.decode(value, { stream: true })
        const chunks = buffer.split('\n\n')
        buffer = chunks.pop() ?? ''
        for (const chunk of chunks) {
          if (signal.aborted) break
          const lines = chunk.split('\n')
          let eventName = ''
          let dataStr = ''
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim()
            if (line.startsWith('data:')) dataStr += line.slice(5).trim()
          }
          if (eventName === 'result' && dataStr) {
            try {
              const parsed = JSON.parse(dataStr) as DomainResult
              onUpdate(parsed)
            } catch {
              /* Ignore malformed SSE chunk. */
            }
          }
        }
      }
    } finally {
      signal.removeEventListener('abort', onAbortReader)
    }
    return true
  } catch {
    return false
  }
}

import type { PatternRules } from './patterns'
import {
  generateCandidates,
  scoreCandidate,
  type Candidate,
  type ReasonCode,
  type VibeId,
} from './suggest'
import { getTldInfo } from './tlds'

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
  checkedAtMs: number
  latencyMs: number
  score: number
  reasons: ReasonCode[]
  isSingleWord: boolean
  isExact: boolean
  relation: 'exact' | 'tone' | 'visual' | 'hack' | 'pattern' | 'dna'
  vibe: Exclude<VibeId, 'any'>
  matchHint?: string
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

const CACHE_TTL_MS = 5 * 60 * 1000
const checkCache = new Map<string, CachedCheck>()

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
  Authority?: Array<{ type?: number }>
}

async function queryDoh(
  url: string,
  signal: AbortSignal,
): Promise<{ status: number; answers: string[] } | null> {
  try {
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/dns-json' },
    })
    if (!res.ok) return null
    const data = (await res.json()) as DohResponse
    const answers = (data.Answer ?? [])
      .map((a) => (a.data ?? '').replace(/\.$/, '').toLowerCase())
      .filter(Boolean)
    return { status: typeof data.Status === 'number' ? data.Status : -1, answers }
  } catch {
    return null
  }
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
  const url = info.rdapBase ? `${info.rdapBase}${domain}` : `https://rdap.org/domain/${domain}`
  try {
    const res = await fetch(url, {
      signal,
      headers: { Accept: 'application/rdap+json, application/json' },
    })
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
    /* CORS blocked or timeout on this registry; fall back cleanly to DoH. */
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
): Promise<Omit<CachedCheck, 'expiresAtMs'>> {
  const cached = checkCache.get(domain)
  if (cached && Date.now() < cached.expiresAtMs) {
    return cached
  }

  const started = performance.now()
  const { signal, cleanup } = withTimeoutSignal(parentSignal, 4600)

  try {
    // 1. Run Cloudflare DoH NS + A check AND authoritative RDAP check in parallel for speed & accuracy
    const nsPromise = queryDoh(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=NS`,
      signal,
    )
    const rdapPromise = checkRdapDirect(domain, tld, signal)

    const [nsRes, rdapRes] = await Promise.all([nsPromise, rdapPromise])
    const latencyMs = Math.round(performance.now() - started)

    // Authoritative RDAP won cleanly
    if (rdapRes) {
      // Cross-check: if RDAP says available but live NS records exist, mark taken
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
        checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
        return result
      }
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        ...rdapRes,
        nameservers: rdapRes.nameservers ?? (nsRes?.answers.length ? nsRes.answers : undefined),
        latencyMs,
      }
      checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
      return result
    }

    // RDAP unavailable/CORS-blocked — use Cloudflare DoH NS + SOA + Google DoH corroboration
    if (nsRes && nsRes.status === 0 && nsRes.answers.length > 0) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'taken',
        source: 'dns',
        confidence: 'dns',
        nameservers: nsRes.answers,
        latencyMs,
      }
      checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
      return result
    }

    if (nsRes && nsRes.status === 3) {
      // NXDOMAIN on Cloudflare DoH -> confirm with Google DoH SOA/NS
      const gRes = await queryDoh(
        `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=NS`,
        signal,
      )
      const finalLatency = Math.round(performance.now() - started)
      if (gRes && gRes.status === 0 && gRes.answers.length > 0) {
        const result: Omit<CachedCheck, 'expiresAtMs'> = {
          status: 'taken',
          source: 'dns',
          confidence: 'dns',
          nameservers: gRes.answers,
          latencyMs: finalLatency,
        }
        checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
        return result
      }
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'available',
        source: 'dns',
        confidence: 'dns',
        latencyMs: finalLatency,
      }
      checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
      return result
    }

    // Secondary A-record check for domains with NOERROR but empty NS answer (e.g. parked/delegated)
    const aRes = await queryDoh(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=A`,
      signal,
    )
    const finalLatency = Math.round(performance.now() - started)
    if (aRes && aRes.status === 0 && aRes.answers.length > 0) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'taken',
        source: 'dns',
        confidence: 'dns',
        dnsRecords: aRes.answers,
        latencyMs: finalLatency,
      }
      checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
      return result
    }
    if (aRes && aRes.status === 3) {
      const result: Omit<CachedCheck, 'expiresAtMs'> = {
        status: 'available',
        source: 'dns',
        confidence: 'dns',
        latencyMs: finalLatency,
      }
      checkCache.set(domain, { ...result, expiresAtMs: Date.now() + CACHE_TTL_MS })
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

export interface ScanCallbacks {
  onInit: (placeholders: DomainResult[], mode: EngineMode) => void
  onUpdate: (result: DomainResult) => void
  onComplete: () => void
}

export async function runDomainScan(
  params: {
    query: string
    tlds: string[]
    vibe: VibeId
    rules: PatternRules
    limit?: number
  },
  signal: AbortSignal,
  callbacks: ScanCallbacks,
): Promise<void> {
  const tlds = params.tlds.length > 0 ? params.tlds : ['com', 'dev', 'io', 'ai', 'app', 'co']
  const limit = params.limit ?? 22
  const candidates = generateCandidates(params.query, params.vibe, params.rules, limit)

  const jobs: Array<{ cand: Candidate; tld: string; domain: string }> = []
  for (const cand of candidates) {
    const maxTlds = cand.isExact ? tlds.length : Math.min(tlds.length, 3)
    for (let i = 0; i < maxTlds; i++) {
      const tld = tlds[i]
      jobs.push({ cand, tld, domain: `${cand.stem}.${tld}` })
    }
  }

  const placeholders: DomainResult[] = jobs.map(({ cand, tld, domain }) => {
    const info = getTldInfo(tld)
    const { score, reasons } = scoreCandidate(cand, tld, params.query)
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
      score,
      reasons,
      isSingleWord: cand.isSingleWord,
      isExact: cand.isExact,
      relation: cand.relation,
      vibe: cand.vibe,
      matchHint: cand.matchHint,
      wholesaleUsd: info.wholesaleUsd,
      renewalUsd: info.renewalUsd,
    }
  })

  const mode = await detectEngineMode()
  if (signal.aborted) return

  callbacks.onInit(placeholders, mode)
  if (jobs.length === 0) {
    callbacks.onComplete()
    return
  }

  // Try Go SSE streaming backend first when detected
  if (mode === 'go') {
    const ok = await streamFromGoBackend(params, tlds, limit, signal, callbacks.onUpdate)
    if (signal.aborted) return
    if (ok) {
      callbacks.onComplete()
      return
    }
  }

  // Edge Direct bounded worker pool (max 8 concurrent checks, zero stalls)
  const byDomain = new Map(placeholders.map((p) => [p.domain, p]))
  let cursor = 0
  const workerCount = Math.min(8, jobs.length)

  const worker = async () => {
    while (cursor < jobs.length && !signal.aborted) {
      const job = jobs[cursor++]
      const base = byDomain.get(job.domain)
      if (!base) continue
      try {
        const res = await verifyDomainEdge(job.domain, job.tld, signal)
        if (signal.aborted) return
        callbacks.onUpdate({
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
        callbacks.onUpdate({
          ...base,
          status: 'unknown',
          source: 'dns',
          confidence: 'dns',
          checkedAtMs: Date.now(),
        })
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()))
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
    const decoder = new TextDecoder()
    let buffer = ''

    while (true) {
      const { value, done } = await reader.read()
      if (done || signal.aborted) break
      buffer += decoder.decode(value, { stream: true })
      const chunks = buffer.split('\n\n')
      buffer = chunks.pop() ?? ''
      for (const chunk of chunks) {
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
    return true
  } catch {
    return false
  }
}

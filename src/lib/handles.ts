import { sanitizeStem } from '../engine/patterns'

export type HandleStatus = 'checking' | 'available' | 'taken' | 'manual_check' | 'unknown'

export interface HandleCheckResult {
  platform: string
  handle: string
  url: string
  status: HandleStatus
}

interface PlatformSpec {
  name: string
  urlTemplate: string
  probeUrl?: string
  /** HTTP status code indicating an unregistered handle (defaults to 404). */
  availableCode?: number
}

export const HANDLE_PLATFORMS: readonly PlatformSpec[] = [
  {
    name: 'GitHub',
    urlTemplate: 'https://github.com/{h}',
    probeUrl: 'https://api.github.com/users/{h}',
    availableCode: 404,
  },
  {
    name: 'npm',
    urlTemplate: 'https://www.npmjs.com/package/{h}',
    probeUrl: 'https://registry.npmjs.org/{h}',
    availableCode: 404,
  },
  {
    name: 'crates.io',
    urlTemplate: 'https://crates.io/crates/{h}',
    probeUrl: 'https://crates.io/api/v1/crates/{h}',
    availableCode: 404,
  },
  {
    name: 'PyPI',
    urlTemplate: 'https://pypi.org/project/{h}/',
    probeUrl: 'https://pypi.org/pypi/{h}/json',
    availableCode: 404,
  },
  {
    name: 'Bluesky',
    urlTemplate: 'https://bsky.app/profile/{h}.bsky.social',
    probeUrl: 'https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor={h}.bsky.social',
    availableCode: 400,
  },
  {
    name: 'X',
    urlTemplate: 'https://x.com/{h}',
  },
  {
    name: 'Instagram',
    urlTemplate: 'https://instagram.com/{h}',
  },
  {
    name: 'YouTube',
    urlTemplate: 'https://www.youtube.com/@{h}',
  },
  {
    name: 'Reddit',
    urlTemplate: 'https://www.reddit.com/user/{h}',
  },
]

const handleCache = new Map<string, HandleCheckResult[]>()

export function buildHandleSkeleton(stem: string): HandleCheckResult[] {
  const clean = sanitizeStem(stem)
  if (!clean) return []
  return HANDLE_PLATFORMS.map((spec) => ({
    platform: spec.name,
    handle: `@${clean}`,
    url: spec.urlTemplate.replace('{h}', encodeURIComponent(clean)),
    status: spec.probeUrl ? 'checking' : 'manual_check',
  }))
}

export async function probeHandles(
  stem: string,
  signal?: AbortSignal,
): Promise<HandleCheckResult[]> {
  const clean = sanitizeStem(stem)
  if (!clean) return []
  const cached = handleCache.get(clean)
  if (cached) return cached

  const results = await Promise.all(
    HANDLE_PLATFORMS.map(async (spec): Promise<HandleCheckResult> => {
      const encoded = encodeURIComponent(clean)
      const url = spec.urlTemplate.replace('{h}', encoded)
      if (!spec.probeUrl) {
        return {
          platform: spec.name,
          handle: `@${clean}`,
          url,
          status: 'manual_check',
        }
      }
      const probeUrl = spec.probeUrl.replace('{h}', encoded)
      const availableCode = spec.availableCode ?? 404
      try {
        const res = await fetch(probeUrl, {
          signal,
          headers: { Accept: 'application/json' },
        })
        let status: HandleStatus = 'unknown'
        if (res.status === availableCode) {
          status = 'available'
        } else if (res.ok) {
          status = 'taken'
        }
        return { platform: spec.name, handle: `@${clean}`, url, status }
      } catch {
        return { platform: spec.name, handle: `@${clean}`, url, status: 'unknown' }
      }
    }),
  )

  if (!signal?.aborted) {
    if (handleCache.size > 200) handleCache.clear()
    handleCache.set(clean, results)
  }
  return results
}

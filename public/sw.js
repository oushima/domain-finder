const SHELL_CACHE = 'solaris-shell-v31'
const APP_NAV_PATH = /^(?:|index\.html)$/

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if (typeof caches !== 'undefined') {
        const names = await caches.keys().catch(() => [])
        await Promise.all(
          names.filter((name) => name !== SHELL_CACHE).map((name) => caches.delete(name)),
        )
      }
      await self.clients.claim()
    })(),
  )
})

function ensureBaseHref(html, scope) {
  if (/<base\b/i.test(html)) return html
  const safeScope = scope.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
  return html.replace(/<head([^>]*)>/i, '<head$1><base href="' + safeScope + '">')
}

async function handleNavigation(request) {
  const scope = self.registration.scope
  const cacheKey = new URL('./', scope).href
  const freshUrl = new URL('./', scope)
  freshUrl.searchParams.set('_sw', String(Date.now()))
  try {
    const res = await fetch(freshUrl.href, {
      method: 'GET',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'text/html,application/xhtml+xml',
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    })
    const ct = res.headers.get('content-type') || ''
    if (res.ok && ct.includes('text/html')) {
      const raw = await res.text()
      if (/<html\b/i.test(raw)) {
        const html = ensureBaseHref(raw, scope)
        const headers = {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        }
        if (typeof caches !== 'undefined') {
          const cache = await caches.open(SHELL_CACHE).catch(() => null)
          if (cache) {
            await cache.put(cacheKey, new Response(html, { status: 200, headers })).catch(() => {})
          }
        }
        return new Response(html, { status: 200, headers })
      }
    }
  } catch {
    /* Network unavailable; fall back to cached shell below. */
  }
  if (typeof caches !== 'undefined') {
    const cache = await caches.open(SHELL_CACHE).catch(() => null)
    const cached = cache ? await cache.match(cacheKey).catch(() => undefined) : undefined
    if (cached) return cached
  }
  return fetch(request)
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || event.request.mode !== 'navigate') return
  let reqUrl
  let scopeUrl
  try {
    reqUrl = new URL(event.request.url)
    scopeUrl = new URL(self.registration.scope)
  } catch {
    return
  }
  if (reqUrl.origin !== scopeUrl.origin || !reqUrl.pathname.startsWith(scopeUrl.pathname)) return
  const rel = reqUrl.pathname.slice(scopeUrl.pathname.length)
  if (!APP_NAV_PATH.test(rel)) return
  event.respondWith(handleNavigation(event.request))
})

self.addEventListener('message', (event) => {
  if (!event.data || typeof event.data !== 'object') return
  if (event.data.type === 'solis-skip-waiting') {
    self.skipWaiting()
    return
  }
  if (event.data.type === 'solis-purge-cache') {
    if (typeof caches !== 'undefined') {
      event.waitUntil(
        caches
          .keys()
          .then((names) => Promise.all(names.map((n) => caches.delete(n))))
          .catch(() => {}),
      )
    }
  }
})

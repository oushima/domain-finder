# Solis — Domain Finder

**Live app:** https://oushima.github.io/domain-finder/

A fast, accurate, minimalist domain availability scanner and creative name finder built with **Vue 3**, **Go**, **Tailwind CSS**, **TypeScript**, and **Motion**.

## Highlights

- **Accurate live verification** — Checks real availability using authoritative **RDAP**, direct **TCP WHOIS** (Go engine), and **Cloudflare DNS-over-HTTPS** with bounded concurrency, strict timeouts, and instant cancellation on query changes.
- **Transparent registrar clarity** — Displays exact-match spotlight status, upfront at-cost wholesale reference pricing, renewal transparency, and full RDAP/DNS inspection.
- **Smart discovery & ranking** — Scores brandability, highlights top available picks, and suggests tone-matched and visual-twin alternatives whenever your exact name is taken.
- **Pattern & letter rules** — Combine _contains_, _excludes_, _starts with_, _ends with_, _exact 1st/2nd/Nth letter positions_ (from start or end), length bounds, `?`/`*`/`C`/`V` masks, and **Single words only** — with or without a search keyword.
- **PWA-first, persistent & multilingual** — Installable mobile-first PWA with iOS Liquid Glass sheets, automatic background build refresh, browser IndexedDB filter/preset persistence, auto-detected live currency conversion, Auto/Light/Dark themes, and native **English (US)**, **Dutch**, and **Japanese** copy.

## Quick Start

```bash
# Frontend (Vite + Vue 3 + Tailwind CSS — runs Edge Direct RDAP/DoH out of the box)
npm install
npm run dev

# Optional Go scanner server (adds direct TCP WHOIS + SSE streaming on :8080)
cd backend && go run ./cmd/server
```

## Verification & Quality

```bash
npm run check   # Privacy/secret leak guard, ESLint, Prettier, vue-tsc, Vitest, Go race tests, build
```

## License

[GNU AGPL-3.0-only](./LICENSE) — Copyright © 2026 **Dennis Juman**. See [NOTICE](./NOTICE).

# Solis — Domain Finder

**Live app:** https://oushima.github.io/domain-finder/

A fast, accurate, minimalist domain availability scanner and creative name finder built with **Vue 3**, **Go**, **Tailwind CSS**, **TypeScript**, and **Motion**.

<p align="center">
  <img src="./docs/screenshots/dark-results.png" alt="Solis Domain Finder — Dark Mode live results" width="100%" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/light-results.png" alt="Light Mode live results" />
    </td>
    <td width="50%">
      <img src="./docs/screenshots/pattern-studio.png" alt="Pattern & letter rules studio" />
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/mobile-view.png" alt="Solis mobile-first responsive view" width="280" />
</p>

## Highlights

- **Accurate, rate-limit-safe live verification** — DNS-first fast-path with authoritative **RDAP**, direct **TCP WHOIS** (Go engine), and multi-provider **DoH failover** (Cloudflare, Google, Quad9), per-host pacing, `429` circuit breakers, and instant cancellation on query changes.
- **Transparent registrar clarity** — Exact-match spotlight status, upfront at-cost wholesale estimates across **160+ world currencies** (auto-detected with live exchange rates & vector SVG flags), renewal transparency, and full RDAP/DNS inspection.
- **Smart discovery & brand DNA** — Ranks top available picks, suggests similar available vibes when a name is taken, supports **Japanese**, **Dutch**, and **cross-language** word vibes, **Real dictionary words only**, **Single words only**, and **Match search term DNA**.
- **Pattern & letter rules** — Combine _contains_, _excludes_, _starts with_, _ends with_, _exact 1st/2nd/Nth letter positions_ (from start or end), length bounds, and `?`/`*`/`C`/`V` masks — works with or without a search keyword.
- **PWA-first, persistent & multilingual** — Installable mobile-first PWA with iOS Liquid Glass sheets, automatic background build refresh, full browser **IndexedDB** persistence for settings, filters & presets, Auto/Light/Dark themes, and native **English (US)**, **Dutch**, and **Japanese** copy.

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

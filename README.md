# Solaris Domain Name Search

Live app: https://oushima.github.io/solaris-domain-name-search/

Domain availability scanner, multilingual name finder, and native Rust MCP server written in Vue 3, Go, Rust, Tailwind CSS, TypeScript, and Motion.

<p align="center">
  <img src="./docs/screenshots/dark-results.png" alt="Solaris dark mode results" width="100%" />
</p>

<table>
  <tr>
    <td width="50%">
      <img src="./docs/screenshots/light-results.png" alt="Solaris light mode results" />
    </td>
    <td width="50%">
      <img src="./docs/screenshots/pattern-studio.png" alt="Pattern and letter rules" />
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/mobile-view.png" alt="Solaris mobile layout" width="280" />
</p>

## What it does

- Runs DNS-first availability checks across Cloudflare, Google, and Quad9 DoH, then confirms open names via RDAP (and direct TCP WHOIS when the optional Go backend is running). Per-host pacing and `429` cooldowns prevent rate limiting, and new queries cancel in-flight scans immediately.
- Scans the full matching candidate pool in one continuous pass so top picks rank across every checked name instead of stopping after a small page.
- Filters by any TLD set, single words only, word type (all, dictionary words only, or invented names only), style, and multi-select across 78 world languages backed by lazy-loaded dictionaries (413,000+ real words cached in IndexedDB).
- Finds words similar by look, sound, meaning, or any combination across selected languages or all 78 languages.
- Inspects any domain for live RDAP, DNS (`NS`, `A`, `MX`, `TXT`), matching handles, and dictionary definitions.
- Ships a native Rust MCP server (`mcp-server/`, stdio JSON-RPC 2.0) exposing all 10 Solaris tools and 2 resources directly to coding agents.
- Supports pattern rules with or without a search term: contains, excludes, starts with, ends with, fixed letter positions from the start or end, min/max length, and `?`/`*`/`C`/`V` masks.
- Shows estimated wholesale prices in 160+ world currencies with live exchange rates, RDAP/DNS inspection, handle checks, shareable search URLs, IndexedDB persistence, Auto/Light/Dark themes, and English, Dutch, and Japanese UI copy.

## Quick start

```bash
# Frontend (Vite + Vue 3 + Tailwind CSS; uses Edge Direct RDAP/DoH by default)
npm install
npm run dev

# Optional Go scanner backend (adds TCP WHOIS and SSE streaming on :8080)
cd backend && go run ./cmd/server

# Native Rust MCP server for coding agents (stdio JSON-RPC 2.0)
cd mcp-server && cargo build --release
```

### MCP config for coding agents

```json
{
  "mcpServers": {
    "solaris": {
      "command": "/path/to/solaris-domain-name-search/mcp-server/target/release/solaris-mcp"
    }
  }
}
```

Tools: `check_domains`, `search_domains`, `find_similar_words`, `inspect_domain`, `define_word`, `find_domain_hacks`, `check_handles`, `list_tlds`, `list_languages`, and `convert_currency`. Resources: `solaris://tlds` and `solaris://languages`.

## Checks

```bash
npm run check
```

Runs the privacy/secret check, ESLint, Prettier, `vue-tsc`, Vitest, Go `vet` + race tests, Rust `fmt` + `clippy` + integration tests, and the production Vite build.

## License

[GNU AGPL-3.0-only](./LICENSE). Copyright 2026 Dennis Juman. See [NOTICE](./NOTICE).

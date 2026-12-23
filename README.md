<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/solaris-icon-readme-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/solaris-icon-readme-light.png" />
    <img src="./docs/solaris-icon-readme-light.png" alt="Solaris app icon" width="96" height="96" />
  </picture>
  <h1>Solaris Domain Name Search</h1>
  <p>
    <strong>Fast, zero-token domain availability scanner, multilingual name finder, and native Rust MCP server.</strong><br />
    Check live RDAP, WHOIS, and DNS across 78 languages and 160+ world currencies — with no accounts, no tracking, and zero LLM calls.
  </p>

  <p>
    <a href="https://oushima.github.io/solaris-domain-name-search/">
      <img src="https://img.shields.io/badge/Live_App-GitHub_Pages-18181B?style=for-the-badge" alt="Live App" />
    </a>
    <a href="./LICENSE">
      <img src="https://img.shields.io/badge/License-AGPL--3.0-18181B?style=for-the-badge" alt="License AGPL-3.0" />
    </a>
    <img src="https://img.shields.io/badge/Vue_3_%C2%B7_Go_%C2%B7_Rust_MCP-0A0A0B?style=for-the-badge" alt="Vue 3, Go, and Rust MCP" />
    <img src="https://img.shields.io/badge/78_Languages-413k+_Words-18181B?style=for-the-badge" alt="78 Languages" />
  </p>

  <p>
    <a href="#screenshots">Screenshots</a> ·
    <a href="#features">Features</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#mcp-server">MCP Server</a> ·
    <a href="#verification">Verification</a>
  </p>
</div>

---

## Screenshots

<p align="center">
  <img src="./docs/screenshots/dark-results.png" alt="Solaris dark mode domain availability results" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/screenshots/light-results.png" alt="Solaris light mode results" /><br />
      <sub><strong>Neutral Light Theme</strong> — Live availability, wholesale estimates &amp; Top Picks</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/screenshots/pattern-studio.png" alt="Pattern and letter rules studio" /><br />
      <sub><strong>Pattern Studio</strong> — Letter rules, positions, masks &amp; saved presets</sub>
    </td>
  </tr>
</table>

<p align="center">
  <img src="./docs/screenshots/mobile-view.png" alt="Solaris mobile-first PWA layout" width="290" /><br />
  <sub><strong>Mobile-First PWA</strong> — Native bottom sheets, thumb dock &amp; iOS safe-area support</sub>
</p>

---

## Features

| Capability                     | What Solaris gives you                                                                                                                                                                                                                                                         |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Live Verification**          | DNS-first availability across Cloudflare, Google, and DNS.SB DoH, confirmed via authoritative RDAP (and direct TCP WHOIS when running the optional Go backend). Per-host pacing and `429` cooldowns prevent rate limiting, and **Stop** halts every worker instantaneously.    |
| **Full-Pool Ranking**          | Scans the entire matching candidate pool in one continuous pass so Top Picks rank across every checked name instead of stopping after a small page.                                                                                                                            |
| **Multilingual Discovery**     | Filter across **78 world languages** backed by lazy-loaded dictionaries (**413,000+ real words** cached in IndexedDB). Find words by **look**, **sound**, **meaning**, or any combination — or filter by **dictionary vs. invented** and **has definition vs. no definition**. |
| **Pattern Studio**             | Works with or without a search term: must contain, must not contain, starts with, ends with, fixed letter positions from the start or end, min/max length, `?`/`*`/`C`/`V` phonetic masks, single words, pronounceability, and undoable resets.                                |
| **Domain Inspector**           | Inspect any domain for live RDAP metadata, DNS records (`NS`, `A`, `MX`, `TXT`), dictionary definitions, synonyms, brandability breakdown, and live availability across **9 social &amp; developer handles** (GitHub, npm, crates.io, PyPI, Bluesky, and more).                |
| **Pricing &amp; Localization** | Estimated wholesale renewal prices across **160+ world currencies** with live exchange rates, browser auto-detection, crisp vector SVG flags, **Auto / Light / Dark** themes, and native **English (US)**, **Dutch**, and **Japanese** copy.                                   |
| **Mobile-First PWA**           | Standalone installable app with balanced iOS safe-area headers, drag-to-dismiss bottom sheets (`LiquidGlassSheet`), a floating thumb-zone `MobileActionBar`, zero-flash spring motion (`motion` v15), and automatic build-hash cache updates.                                  |
| **Privacy &amp; Persistence**  | Zero accounts, zero analytics, strict `no-referrer` policy, shareable search URLs, reversible shortlist clearing, and full IndexedDB workspace persistence.                                                                                                                    |

---

## Architecture

```mermaid
flowchart LR
  subgraph Client["Web App / Mobile PWA (Vue 3 + TypeScript)"]
    UI["Search · Pattern Studio · Inspector · Shortlist"]
    Edge["Edge Direct Scanner (DoH + RDAP)"]
    IDB[("IndexedDB (Dicts · Presets · Shortlist)")]
  end

  subgraph OptionalGo["Optional Go Backend (:8080)"]
    GoAPI["TCP WHOIS + SSE Streaming"]
  end

  subgraph RustMCP["Native Rust MCP Server (stdio JSON-RPC 2.0)"]
    MCP["solaris-mcp (10 Tools · 2 Resources)"]
  end

  Public["Public RDAP · DNS-over-HTTPS · Wiktionary · Handle APIs"]

  UI --> Edge
  UI --> IDB
  UI -. optional .-> GoAPI
  Edge --> Public
  GoAPI --> Public
  MCP --> Public
```

---

## Quick Start

### 1. Web App (default Edge Direct mode)

```sh
npm install
npm run dev
```

Runs on `http://127.0.0.1:5173` using live browser-direct RDAP and DNS-over-HTTPS.

### 2. Optional Go Scanner Backend

Adds direct TCP WHOIS verification and SSE streaming on `:8080`:

```sh
npm run server
# or run frontend + backend together:
npm run dev:all
```

### 3. Native Rust MCP Server

```sh
cd mcp-server
cargo build --release
```

---

## MCP Server

Register `solaris-mcp` with any MCP-compatible coding agent (Claude Code, OpenAI Codex, Antigravity, etc.):

```json
{
  "mcpServers": {
    "solaris": {
      "command": "/path/to/solaris-domain-name-search/mcp-server/target/release/solaris-mcp"
    }
  }
}
```

### Tools &amp; Resources

| Tool                 | Purpose                                                                                   |
| :------------------- | :---------------------------------------------------------------------------------------- |
| `check_domains`      | Batch-verify availability across RDAP/DNS for explicit domains                            |
| `search_domains`     | Search and rank candidates with full TLD, tone, language, pattern, and definition filters |
| `find_similar_words` | Discover names similar by look, sound, meaning, or any mix across 78 languages            |
| `inspect_domain`     | Fetch deep RDAP registration data, DNS records (`NS`/`A`/`MX`/`TXT`), and score details   |
| `define_word`        | Look up live dictionary definitions and synonyms                                          |
| `find_domain_hacks`  | Generate valid domain hack combinations for a word or phrase                              |
| `check_handles`      | Probe matching handle availability across 9 developer &amp; social platforms              |
| `list_tlds`          | List supported TLDs, categories, and estimated wholesale renewal pricing                  |
| `list_languages`     | List all 78 supported dictionary languages                                                |
| `convert_currency`   | Convert wholesale estimates across 160+ world currencies                                  |

**Resources:** `solaris://tlds` · `solaris://languages`

---

## Verification

Run the full check suite (privacy/secret scan, ESLint, Prettier, `vue-tsc`, Vitest, Go `vet` + race tests, Rust `fmt` + `clippy` + integration tests, and production Vite build):

```sh
npm run check
```

## License

Copyright © 2026 Dennis Juman. Licensed under the [GNU Affero General Public License v3.0 (`AGPL-3.0-only`)](./LICENSE). See [NOTICE](./NOTICE) for attribution details.

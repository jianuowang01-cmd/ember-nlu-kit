# Ember NLU Kit

**A zero-login, static-first 5-layer lightweight NLU & chunked workspace architecture for browser-native AI tools.**

English | [简体中文](./README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#repository-structure)
[![Static First](https://img.shields.io/badge/hosting-static%20first-orange.svg)](#1-single-file-to-static-chunked-architecture-14-mb--153-kb)

---

## Why This Architecture Exists

Many internal knowledge workspaces, brand studios, and product-ops tools start as a single-file HTML prototype or a fragile prompt wrapper around a remote LLM. Both hit a wall in production:

1. **Bloated single-file bundles** (~14 MB HTML with embedded datasets & base64 images) destroy first-load performance.
2. **Pure LLM chatbots** hallucinate product specs, prices, and links, require login/API billing, and fail when offline or behind corporate networks.
3. **Naive keyword scripts** break on bilingual queries (`2026年2月`, `近 7 天`), hyphenated brand names (`Peak-Line` vs `PeakLine`), negation (`no video NX500P`), and competitor SKU collisions.

**Ember NLU Kit** solves all three with one core design rule:

> **Lightweight NLU only translates natural language into a strict Intent JSON. All factual retrieval runs against deterministic, lazy-loaded static JSON chunks — zero login, zero hallucination, instant first paint.**

---

## Architecture Highlights

### 1. Single-File to Static Chunked Architecture (`14 MB → 153 KB`)

Moving from an all-in-one HTML prototype to a production static site without introducing a database or backend server:

| Optimization | Before (Single-File HTML) | After (Static Chunked) | Pattern Included |
|---|---:|---:|---|
| Initial HTML payload | **14.03 MB** (~9.9 MB gzipped) | **153 KB** (**-98.9%**) | Externalized static chunks |
| Embedded datasets | Inlined into initial `<script>` | `/data/*.json?v=<hash>` fetched on first query | [`src/lazy-loader.js`](./src/lazy-loader.js) |
| Cover thumbnails | Hundreds of base64 images inlined | External `/assets/covers/*` + native `loading="lazy"` | Immutable CDN cache |
| Browser AI model | Auto-preloaded on startup (competing for bandwidth) | Loaded **only on demand** with strict latency timeout | [`src/ember-nlu.js`](./src/ember-nlu.js) |
| Offline HTML export | Forced every visitor to download the full bundle | Assembled **on click** only when exporting offline copy | `buildOfflineHtml()` |
| Caching strategy | All-or-nothing HTML reload | Versioned query hashes + [`_headers`](./_headers) | Cloudflare Pages / Netlify |

---

### 2. Zero-Login Browser-Native 5-Layer Architecture

Open [`docs/architecture.html`](./docs/architecture.html) in any browser for an interactive, zero-dependency 5-layer diagram with clickable query traces and module inspector.

```text
L1  User Input           Command Bar (@module, /brief)  +  Multi-Turn Chat
         │
         ▼
L2  EmberNLU Cascade     Tier 1: Optional Edge API (Cloudflare Workers AI, POST /api/nlu)
    (Auto-Fallback)        └─► Tier 2A: Chrome Built-in AI (Gemini Nano / window.LanguageModel)
                             └─► Tier 2B: Transformers.js (multilingual-e5-small, browser-cached)
                               └─► Tier 3: Deterministic Local Rules (0ms, always runs first!)
         │
         ▼
L3  Intent JSON Firewall src/schema.js · sanitizePlan()
                         Canonical brands/channels · Exclusion precedence · Strict schema
         │
         ▼
L4  Grounded Data Layer  src/lazy-loader.js · /data/*.json + /assets/*
                         Deterministic catalog / content / competitor retrieval (0% hallucination)
         │
         ▼
L5  State Machine UI     clarify (NFKC-safe SKU pick) · review (cited card) · direct / offline export
```

---

### 3. Hybrid Rule + Local Semantic Model Routing

Instead of letting a neural model override deterministic logic, Ember NLU runs **Tier 3 first (0ms)** and uses higher tiers **selectively**:

- **Authoritative Deterministic Guard**: If Tier 3 already resolved explicit entities, dates, SKU clarifications, or exclusions (`no video NX500P`, `2026年2月视频`, `ApexSound Aero E-420`), Ember returns immediately in `0ms` so a fuzzy semantic score can never widen a scoped query into an unintended multi-agent report.
- **Selective Semantic Enhancement**: For open-ended colloquial queries (e.g., *"what angles should we pitch creators next week?"*), Tier 2A (Chrome Built-in AI) or Tier 2B (`Xenova/multilingual-e5-small` via Transformers.js) computes bilingual cosine similarity against configurable route prototypes — bounded by a strict `Promise.race` timeout (`apiTimeoutMs`, default `2500ms`) so cold model downloads never stall the user.
- **Schema Firewall (`sanitizePlan`)**: Every model output passes through [`src/schema.js`](./src/schema.js), enforcing canonical entity names (`Peak-Line → PeakLine`, `yt → YouTube`), exclusion precedence, and regex-safe SKU handling.
- **Production Pitfalls Solved in Tier 3**:
  - **Bilingual dates before spacing**: Parses `2026年2月`, `近 7 天`, `last 14 days`, `上周` before CJK/ASCII whitespace transforms.
  - **Phrase-level negation**: `no video NX500P` excludes `video` without swallowing `NX500P`; `not peakline prices` excludes `PeakLine` while keeping `price: true`.
  - **Competitor SKU isolation**: Strips known rival SKU patterns (e.g., `Aero E-420`) before matching own SKUs (e.g., `LX420`) so rival lookups never collide or trigger false clarification prompts.
  - **Price & year guards**: `YouTube 2026 under 500` never mistakes `2026` or `500` for an ambiguous product code.
  - **NFKC-safe fullwidth clarification**: Typing fullwidth `５００` triggers candidate selection (`NX500P`, `NX500`), and clicking a candidate replaces the token safely via NFKC normalization — eliminating infinite clarify loops.

---

### 4. On-Demand Offline HTML Packaging

Many teams still need a single `.html` file they can email or open without internet access. Instead of serving a 14 MB `index.html` to everyone, [`src/lazy-loader.js`](./src/lazy-loader.js) demonstrates the **on-demand bundler pattern**:

1. Normal web traffic loads a tiny HTML shell (`~150 KB`) and fetches `/data/*.json` on demand.
2. Only when a user clicks **Download Offline Copy** does the browser fetch the lightweight shell template + current JSON chunks and call `buildOfflineHtml()` (escaping `<` as `\u003c` to prevent `</script>` injection) to generate a downloadable Blob on the fly.

---

## Repository Structure

```text
ember-nlu-kit/
├── README.md                  # English documentation
├── README.zh-CN.md            # Chinese documentation (简体中文)
├── config.js                  # 3-Tier cascade & timeout configuration
├── _headers                   # Versioned static caching headers (Cloudflare Pages / Netlify)
├── src/
│   ├── ember-nlu.js           # Unified NLU facade (Tier 1 -> 2A -> 2B -> 3)
│   ├── fallback-rules.js      # Tier 3 deterministic bilingual engine (0ms, zero deps)
│   ├── semantic-router.js     # Tier 2A Chrome Built-in AI + Tier 2B Transformers.js router
│   ├── schema.js              # Intent JSON firewall, entity normalization, NFKC token replacer
│   └── lazy-loader.js         # Race-safe lazy JSON store + on-demand offline HTML packager
├── examples/
│   └── demo-domain.js         # 100% fictional "NovaGear" sample domain configuration
├── functions/
│   └── api/nlu.js             # Optional Tier 1 Cloudflare Pages Function (Workers AI)
├── demo/
│   └── index.html             # Zero-build live interactive NLU playground
├── docs/
│   └── architecture.html      # Zero-dependency interactive 5-layer architecture visualizer (EN/ZH)
└── tests/
    └── run-tests.mjs          # 14 automated regression tests
```

---

## Quick Start

### 1. Run the Interactive Demo & Architecture Diagram Locally

No build step or `npm install` required — just serve the folder with any static HTTP server:

```bash
python3 -m http.server 8080
```

Then open:
- **Live NLU Playground**: `http://localhost:8080/demo/`
- **Interactive 5-Layer Architecture Diagram**: `http://localhost:8080/docs/architecture.html`

### 2. Run the Regression Test Suite

```bash
node tests/run-tests.mjs
```

### 3. Plug Into Your Own Domain

Pass your own product catalog, competitor aliases, rival SKU patterns, and semantic prototypes into `createEmberNLU()`:

```js
import { createEmberNLU } from "./src/ember-nlu.js";
import { DEMO_DOMAIN } from "./examples/demo-domain.js";

const nlu = createEmberNLU({
  domain: DEMO_DOMAIN, // Replace with your own domain config
  config: {
    apiEndpoint: "",           // Set "/api/nlu" to enable Tier 1 Cloudflare Workers AI
    enableChromeBuiltInAI: true,
    enableBrowserSemantic: true,
    apiTimeoutMs: 2500
  }
});

// Synchronous 0ms parse (Tier 3)
const fastPlan = nlu.parseSync("no video NX500P");

// Full progressive cascade (Tier 1 -> 2A -> 2B -> 3)
const smartPlan = await nlu.parse("/brief NX500P camping");
```

### 4. Optional Tier 1 Upgrade (Cloudflare Pages + Workers AI)

When you want edge LLM parsing on mobile without client-side downloads:
1. Deploy the static site to **Cloudflare Pages** (with [`functions/api/nlu.js`](./functions/api/nlu.js) included).
2. Add a Workers AI binding named `AI` in Cloudflare Pages settings and add your site origin to `ALLOWED_ORIGINS`.
3. Set `apiEndpoint: "/api/nlu"` in [`config.js`](./config.js) — zero frontend code changes required.

---

## Privacy & Sanitization Note

All sample products (`NX500P`, `LX420`), brand names (`NovaGear`, `PeakLine`, `ApexSound`), and demo records in this repository are **100% fictional** and created strictly to demonstrate the architecture and test suite.

## License

[MIT](./LICENSE)

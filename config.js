/**
 * config.js — Ember NLU 3-Tier Runtime Configuration
 *
 * Cascade order:
 *   Tier 1  -> Optional remote/edge API (e.g. Cloudflare Pages Functions + Workers AI)
 *   Tier 2A -> Chrome Built-in AI (Gemini Nano / window.LanguageModel, zero download)
 *   Tier 2B -> Browser-native open-source semantic router (Transformers.js e5-small)
 *   Tier 3  -> Deterministic local rule engine (0ms, offline-ready, always available)
 */

export const EMBER_CONFIG = {
  // Tier 1: Optional remote/edge NLU endpoint.
  // - Set to "/api/nlu" when deploying with Cloudflare Pages Functions (functions/api/nlu.js)
  // - Leave empty "" for 100% static hosting (GitHub Pages, Cloudflare Pages static, Nginx)
  apiEndpoint: "",

  // Upper bound (ms) for remote API or browser semantic inference before falling back to Tier 3
  apiTimeoutMs: 2500,

  // Tier 2A: Probe Chrome Built-in AI (window.LanguageModel) when available
  enableChromeBuiltInAI: true,

  // Tier 2B: Open-source multilingual embeddings (45-110 MB on cold fetch, MIT licensed).
  // Defaults to false so static sites never trigger surprise cold-start downloads or timeouts;
  // opt in via window.EMBER_NLU_CONFIG = { enableBrowserSemantic: true } or host under "/models/".
  enableBrowserSemantic: false,

  // Multilingual embedding model ID (supports Chinese/English cross-lingual matching)
  semanticModelId: "Xenova/multilingual-e5-small",
  semanticDtype: "q8",
  semanticCdnUrl: "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3",
  // Optional self-hosted model directory (e.g. "/models/") to avoid third-party model fetches
  semanticLocalModelBaseUrl: "",

  // Cosine similarity threshold (0-1) for semantic route matching
  semanticThreshold: 0.78,

  // Enable verbose console diagnostics
  debug: false
};

/**
 * Allows the host page to override any setting at runtime via window.EMBER_NLU_CONFIG.
 */
export function getEmberConfig() {
  const override =
    typeof window !== "undefined" && window.EMBER_NLU_CONFIG
      ? window.EMBER_NLU_CONFIG
      : {};
  return { ...EMBER_CONFIG, ...override };
}

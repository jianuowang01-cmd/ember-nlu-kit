/**
 * src/ember-nlu.js — Unified Ember NLU Facade (Single Public Entrypoint)
 *
 * Execution strategy:
 *   1. Always run Tier 3 deterministic rules first (0ms) to extract authoritative
 *      entities, dates, SKU isolation, exclusions, and clarification candidates.
 *   2. If Tier 1 remote/edge API is configured, attempt structured NLU with timeout.
 *   3. Otherwise, only invoke Tier 2 (Chrome Built-in AI -> Transformers.js) when the
 *      query is open-ended/colloquial without authoritative constraints, bounded by
 *      a strict timeout budget so cold downloads never stall UX.
 */

import { getEmberConfig } from "../config.js";
import { parseFallback } from "./fallback-rules.js";
import { sanitizePlan, replaceUnclearToken, brandKey } from "./schema.js";
import {
  tryChromeBuiltInAI,
  tryBrowserSemanticRoute,
  warmupBrowserSemantic
} from "./semantic-router.js";

async function tryRemoteApi(query, config) {
  if (!config.apiEndpoint || typeof fetch !== "function") return null;

  const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), config.apiTimeoutMs || 2500) : null;

  try {
    const resp = await fetch(config.apiEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: query }),
      signal: ctrl?.signal
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    if (data?.ok && data.plan) {
      return { plan: data.plan, engine: data.engine || "remote-api" };
    }
    return null;
  } catch (err) {
    if (config.debug) console.warn("[EmberNLU] Remote API fallback:", err);
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class EmberNLU {
  constructor(options = {}) {
    this.options = options;
  }

  getConfig() {
    return { ...getEmberConfig(), ...(this.options.config || {}) };
  }

  getDomain(runtimeOpts = {}) {
    return runtimeOpts.domain || this.options.domain || {};
  }

  /**
   * Synchronous Tier 3 parse (0ms, zero network, ideal for instant UI feedback or unit tests).
   */
  parseSync(query, runtimeOpts = {}) {
    return parseFallback(query, { ...this.options, ...runtimeOpts });
  }

  /**
   * Asynchronous progressive parse: Tier 1 -> Tier 2A -> Tier 2B -> Tier 3.
   */
  async parse(query, runtimeOpts = {}) {
    const config = this.getConfig();
    const domain = this.getDomain(runtimeOpts);
    const basePlan = this.parseSync(query, runtimeOpts);

    if (!basePlan.q) return basePlan;

    // Tier 1: Optional edge/serverless API
    const remote = await tryRemoteApi(basePlan.q, config);
    if (remote?.plan) {
      return sanitizePlan(remote.plan, basePlan, remote.engine, domain);
    }

    // Authoritative guard: if deterministic rules already resolved explicit constraints,
    // do not let a fuzzy semantic router widen a scoped lookup into an unintended report.
    if (
      basePlan.auto ||
      basePlan.models.length ||
      basePlan.brands.length ||
      basePlan.channels.length ||
      basePlan.unclear.length ||
      basePlan.range ||
      basePlan.neg ||
      basePlan.analytics ||
      basePlan.templates ||
      basePlan.hooks ||
      basePlan.storyboard ||
      basePlan.price ||
      basePlan.video ||
      basePlan.brief
    ) {
      return basePlan;
    }

    // Tier 2A / 2B bounded by a strict latency budget
    let timer;
    try {
      return await Promise.race([
        this.parseBrowser(basePlan, config, domain),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(basePlan), config.apiTimeoutMs || 2500);
        })
      ]);
    } catch {
      return basePlan;
    } finally {
      clearTimeout(timer);
    }
  }

  async parseBrowser(basePlan, config, domain) {
    // Tier 2A: Chrome Built-in AI (Gemini Nano)
    const builtIn = await tryChromeBuiltInAI(basePlan.q, config, domain);
    if (builtIn) {
      return sanitizePlan(builtIn, basePlan, "chrome-builtin-ai", domain);
    }

    // Tier 2B: Transformers.js multilingual semantic router
    const semantic = await tryBrowserSemanticRoute(
      basePlan.positive || basePlan.q,
      config,
      domain
    );
    if (semantic && (semantic.agents.length || semantic.brief)) {
      return sanitizePlan(
        { agents: semantic.agents, brief: semantic.brief },
        { ...basePlan, semanticScores: semantic.scores },
        "browser-semantic-e5",
        domain
      );
    }

    return basePlan;
  }

  warmup() {
    warmupBrowserSemantic(this.getConfig(), this.getDomain());
  }

  replaceUnclearToken(originalQuery, rawToken, chosenModel) {
    return replaceUnclearToken(originalQuery, rawToken, chosenModel);
  }

  brandKey(name) {
    return brandKey(name);
  }
}

export function createEmberNLU(options = {}) {
  return new EmberNLU(options);
}

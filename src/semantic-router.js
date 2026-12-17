/**
 * src/semantic-router.js — Tier 2 Zero-Login Browser-Native Semantic Engine
 *
 * - Tier 2A: Chrome Built-in AI (Gemini Nano / window.LanguageModel) — zero download, structured JSON.
 * - Tier 2B: Transformers.js + Xenova/multilingual-e5-small (MIT) — cross-browser, cached locally
 *            after first load, replaces brittle keyword/TF-IDF classifiers with cosine similarity.
 */

const DEFAULT_PROTOTYPES = {
  catalog: [
    "query: Product features, specifications, price, hardware specs, accessories",
    "query: 产品卖点、型号参数、硬件规格、官方售价、配件信息"
  ],
  content: [
    "query: Past social media posts, YouTube videos, TikTok clips, Instagram reels, blog articles",
    "query: 以前发过的视频、历史素材、社媒帖子、官网博客文章"
  ],
  competitor: [
    "query: Competitor radar, rival brands prices, promotions, market monitoring",
    "query: 竞品动态、友商价格、竞争对手促销折扣、同行监控"
  ],
  brief: [
    "query: Creator brief, filming plan, video script, storyboard, opening hook, collaboration ideas",
    "query: 给红人的拍摄简报、达人合作方案、视频选题策划、开场创意、分镜脚本"
  ],
  templates: [
    "query: Email signature template, brand guidelines, reusable setup guide",
    "query: 邮件签名设置、模板规范、操作指南"
  ],
  analytics: [
    "query: Workspace usage statistics, page views, downloads, active module counts",
    "query: 工作台使用情况统计、页面访问量、下载次数"
  ]
};

function buildSystemPrompt(domain = {}) {
  const brandList = [...new Set(Object.values(domain.brands || {}))].join(", ") || "None";
  const workspace = domain.workspaceName || "Static Agent Studio";
  return `You are the NLU router for ${workspace}.
Return ONLY valid JSON without markdown fences:
{"agents":[],"models":[],"brands":[],"channels":[],"topics":[],"exclude":{"brands":[],"channels":[],"models":[],"topics":[],"video":false},"dateRange":null,"brief":false,"price":false,"featured":false}
Valid agents: catalog, content, competitor, hooks, storyboard, templates, analytics.
Canonical brands: ${brandList}.
Canonical channels: YouTube, Instagram, TikTok, Facebook, Blog.`;
}

let chromeSessionPromise = null;
let embedderPromise = null;
let cosSimFn = null;
const prototypeVecsCache = new WeakMap();

/**
 * Tier 2A: Probe Chrome Built-in AI (Gemini Nano Prompt API).
 */
export async function tryChromeBuiltInAI(query, config, domain = {}) {
  if (!config.enableChromeBuiltInAI) return null;
  if (typeof window === "undefined" || !window.LanguageModel) return null;

  try {
    const availability = await window.LanguageModel.availability();
    if (availability !== "available") return null;

    if (!chromeSessionPromise) {
      chromeSessionPromise = window.LanguageModel.create({
        systemPrompt: buildSystemPrompt(domain)
      });
    }
    const baseSession = await chromeSessionPromise;
    // Clone an isolated session per query when supported so prior turns never bleed
    // into subsequent NLU classifications or exhaust the context window.
    const isolated = typeof baseSession.clone === "function" ? await baseSession.clone() : baseSession;
    const today = new Date().toISOString().slice(0, 10);
    let raw;
    try {
      raw = await isolated.prompt(`Today is ${today}. User query: ${query}`);
    } finally {
      if (isolated !== baseSession) isolated.destroy?.();
    }
    const cleaned = String(raw || "").trim().replace(/^```(?:json)?\s*|\s*```$/gi, "");
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    chromeSessionPromise = null;
    return null;
  }
}

/**
 * Tier 2B: Load Transformers.js multilingual embedding pipeline on demand.
 */
async function loadSemanticEngine(config, domain = {}) {
  if (!embedderPromise) {
    embedderPromise = (async () => {
      const mod = await import(/* @vite-ignore */ config.semanticCdnUrl);
      cosSimFn = mod.cos_sim;
      if (config.semanticLocalModelBaseUrl && mod.env) {
        mod.env.allowRemoteModels = false;
        mod.env.localModelPath = config.semanticLocalModelBaseUrl;
      }
      return mod.pipeline("feature-extraction", config.semanticModelId, {
        dtype: config.semanticDtype || "q8"
      });
    })();
  }
  const embedder = await embedderPromise;

  const prototypes = domain.routePrototypes || DEFAULT_PROTOTYPES;
  if (!prototypeVecsCache.has(prototypes)) {
    const promise = (async () => {
      const out = {};
      for (const [label, texts] of Object.entries(prototypes)) {
        const vecs = [];
        for (const text of texts) {
          const res = await embedder(text, { pooling: "mean", normalize: true });
          vecs.push(res.data);
        }
        out[label] = vecs;
      }
      return out;
    })();
    prototypeVecsCache.set(prototypes, promise);
  }

  return {
    embedder,
    prototypeVecs: await prototypeVecsCache.get(prototypes),
    cosSim: cosSimFn
  };
}

/**
 * Compute cosine similarity between the user query and route prototypes.
 * Multi-intent safe: keeps top labels within a 0.045 margin of topScore (up to 2 intents).
 */
export async function tryBrowserSemanticRoute(query, config, domain = {}) {
  if (!config.enableBrowserSemantic) return null;
  if (typeof window === "undefined") return null;

  try {
    const { embedder, prototypeVecs, cosSim } = await loadSemanticEngine(config, domain);
    const qOut = await embedder(`query: ${query}`, { pooling: "mean", normalize: true });
    const qVec = qOut.data;

    const scores = {};
    for (const [label, vecs] of Object.entries(prototypeVecs)) {
      scores[label] = Math.max(...vecs.map((v) => cosSim(qVec, v)));
    }

    const threshold = config.semanticThreshold ?? 0.78;
    const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    const topScore = sorted[0]?.[1] || 0;

    const hits = sorted
      .filter(([, s]) => s >= threshold && topScore - s <= 0.045)
      .map(([k]) => k);

    // Similar scores across 3+ unrelated routes indicate ambiguity rather than high confidence
    if (hits.length > 2) return null;

    const agents = hits.filter((k) => k !== "brief");
    const brief = hits.includes("brief");

    return { agents, brief, scores };
  } catch (err) {
    if (config.debug) console.warn("[EmberNLU] Browser semantic router skipped:", err);
    return null;
  }
}

/**
 * Optional idle warmup. Avoid calling during critical first paint if optimizing TTI.
 */
export function warmupBrowserSemantic(config, domain = {}) {
  if (!config.enableBrowserSemantic || typeof window === "undefined") return;
  const run = () => {
    loadSemanticEngine(config, domain).catch(() => {});
  };
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(run, { timeout: 3000 });
  } else {
    setTimeout(run, 1200);
  }
}

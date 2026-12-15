/**
 * src/schema.js — Unified Intent JSON Protocol & Entity Normalization Firewall
 *
 * Acts as a strict contract between all NLU tiers (Edge LLM / Browser AI / Rules)
 * and downstream deterministic data engines so the UI never crashes on malformed output.
 */

export const CANONICAL_AGENTS = [
  "catalog",
  "content",
  "competitor",
  "hooks",
  "storyboard",
  "templates",
  "analytics"
];

export const CANONICAL_CHANNELS = {
  youtube: "YouTube",
  yt: "YouTube",
  ytb: "YouTube",
  "油管": "YouTube",
  instagram: "Instagram",
  ig: "Instagram",
  ins: "Instagram",
  insta: "Instagram",
  tiktok: "TikTok",
  tt: "TikTok",
  "抖音": "TikTok",
  facebook: "Facebook",
  fb: "Facebook",
  "脸书": "Facebook",
  blog: "Blog",
  blogs: "Blog",
  "博客": "Blog"
};

/**
 * Safely escape regex metacharacters (prevents SyntaxError on SKUs containing "+" or ".").
 */
export function escapeRegex(str) {
  return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compact brand comparison key ("Peak-Line" / "Peak Line" / "PeakLine" -> "peakline").
 */
export function brandKey(raw) {
  return String(raw || "").trim().toLowerCase().replace(/[- ]/g, "");
}

/**
 * Normalize a raw brand mention against the active domain dictionary.
 */
export function normalizeBrand(raw, domain = {}) {
  const table = domain.brands || {};
  const key = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  const compact = key.replace(/[- ]/g, "");
  return table[key] || table[compact] || null;
}

/**
 * Normalize a raw channel alias ("yt" / "油管" -> "YouTube").
 */
export function normalizeChannel(raw) {
  const key = String(raw || "").trim().toLowerCase().replace(/\s+/g, "");
  return CANONICAL_CHANNELS[key] || null;
}

export function uniq(arr) {
  return [...new Set((arr || []).filter(Boolean))];
}

export function isValidIsoDate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

/**
 * Validate, normalize, and merge model output onto the deterministic base plan.
 * Guarantees canonical entity names, conflict-free exclusions, and consistent routing flags.
 */
export function sanitizePlan(raw, basePlan, engineName = "unknown", domain = {}) {
  const out = { ...basePlan, engine: engineName };
  if (!raw || typeof raw !== "object") return out;

  const agents = uniq(
    (Array.isArray(raw.agents) ? raw.agents : [])
      .map((a) => String(a || "").toLowerCase().trim())
      .filter((a) => CANONICAL_AGENTS.includes(a))
  );

  if (agents.length) {
    for (const agent of CANONICAL_AGENTS) {
      out[agent] = agents.includes(agent);
    }
  }

  if (Array.isArray(raw.models) && raw.models.length) {
    out.models = uniq(raw.models.map((m) => String(m).trim().toUpperCase()));
  }
  if (Array.isArray(raw.brands) && raw.brands.length) {
    out.brands = uniq(raw.brands.map((b) => normalizeBrand(b, domain)).filter(Boolean));
  }
  if (Array.isArray(raw.channels) && raw.channels.length) {
    out.channels = uniq(raw.channels.map(normalizeChannel).filter(Boolean));
  }
  if (Array.isArray(raw.topics) && raw.topics.length) {
    out.topics = uniq(raw.topics.map((t) => String(t).trim().toLowerCase()));
  }

  if (raw.exclude && typeof raw.exclude === "object") {
    out.excluded = {
      brand: uniq([
        ...(out.excluded?.brand || []),
        ...(raw.exclude.brands || []).map((b) => normalizeBrand(b, domain))
      ]),
      channel: uniq([
        ...(out.excluded?.channel || []),
        ...(raw.exclude.channels || []).map(normalizeChannel)
      ]),
      sku: uniq([
        ...(out.excluded?.sku || []),
        ...(raw.exclude.models || []).map((m) => String(m).trim().toUpperCase())
      ]),
      topic: uniq([
        ...(out.excluded?.topic || []),
        ...(raw.exclude.topics || []).map((t) => String(t).trim().toLowerCase())
      ])
    };
    if (typeof raw.exclude.video === "boolean") {
      out.blockedVideo = out.blockedVideo || raw.exclude.video;
    }
  }

  if (
    Array.isArray(raw.dateRange) &&
    raw.dateRange.length === 2 &&
    isValidIsoDate(raw.dateRange[0]) &&
    isValidIsoDate(raw.dateRange[1])
  ) {
    out.range = [raw.dateRange[0], raw.dateRange[1]];
  }
  if (typeof raw.brief === "boolean") out.brief = out.brief || raw.brief;
  if (typeof raw.price === "boolean") out.price = out.price || raw.price;
  if (typeof raw.featured === "boolean") out.featured = out.featured || raw.featured;

  // Enforce exclusion precedence: remove any positive item that was explicitly excluded
  out.brands = out.brands.filter((b) => !out.excluded.brand.includes(b));
  out.channels = out.channels.filter((c) => !out.excluded.channel.includes(c));
  out.models = out.models.filter((m) => !out.excluded.sku.includes(m));
  out.topics = out.topics.filter((t) => !out.excluded.topic.includes(t));

  const multi = [out.catalog, out.content, out.competitor].filter(Boolean).length > 1;
  out.auto = Boolean(
    out.auto ||
      multi ||
      out.brief ||
      out.featured ||
      out.models.length > 1 ||
      out.brands.length > 1 ||
      out.channels.length > 1 ||
      (out.range && (out.content || out.competitor)) ||
      out.excluded.brand.length ||
      out.excluded.channel.length ||
      out.excluded.sku.length ||
      out.blockedVideo
  );

  out.agents = CANONICAL_AGENTS.filter((a) => Boolean(out[a]));
  return out;
}

/**
 * NFKC-safe boundary token replacement for clarification flows.
 * Prevents infinite loops when the original query used fullwidth digits (e.g. "５００").
 */
export function replaceUnclearToken(originalQuery, rawToken, chosenModel) {
  const normalized = String(originalQuery || "").normalize("NFKC");
  const rx = new RegExp(`(?<![a-z0-9])${escapeRegex(rawToken)}(?![a-z0-9])`, "i");
  if (rx.test(normalized)) return normalized.replace(rx, chosenModel);
  return normalized.replace(rawToken, chosenModel);
}

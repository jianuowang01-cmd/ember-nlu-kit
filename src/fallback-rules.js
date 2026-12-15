/**
 * src/fallback-rules.js — Tier 3 Deterministic Bilingual NLU Engine (0ms, Zero-Dependency)
 *
 * Designed as the rock-solid foundation beneath optional semantic/LLM tiers:
 * 1. NFKC normalization & Chinese/English date-range parsing BEFORE spacing transforms
 * 2. Phrase-level negation splitting (never swallows following entities like "no video NX500P")
 * 3. Competitor SKU isolation (prevents rival SKUs from colliding with own SKUs or triggering false clarifies)
 * 4. Canonical brand & channel normalization ("Peak-Line" -> "PeakLine", "yt" -> "YouTube")
 * 5. Targeted ambiguous-SKU clarification + explicit /brief & multi-turn follow-up detection
 */

import { CANONICAL_AGENTS, escapeRegex, uniq } from "./schema.js";

const CHANNEL_RULES = [
  ["Instagram", /\b(?:ig|ins|insta|instagram)\b|照片墙/i],
  ["YouTube", /\b(?:yt|ytb|youtube)\b|油管/i],
  ["TikTok", /\b(?:tt|tik\s*tok)\b|抖音/i],
  ["Facebook", /\b(?:fb|facebook)\b|脸书/i],
  ["Blog", /\bblogs?\b|博客|官网文章/i]
];

export const REPORT_CUE_RE =
  /报告|周报|简报|策划案|拍摄方案|拍摄脚本|提纲|复盘|汇总|整理成|总结|分镜脚本|\/brief\b|\b(?:brief|report|recap|digest|summari[sz]e|roundup|weekly)\b/i;

export const CONTEXT_FOLLOWUP_RE =
  /^(?:帮我?|请|把(?:这些|上面|刚才|上述)?|整理|生成|做|写|一份|个|一|简报|复盘|报告|汇总|总结|归纳|成|一下|下|吧|\s|[。！!])+$|^(?:please |can you )?(?:generate |create |write |make |turn (?:this|it|these) into )?(?:a |an |the )?(?:summary|report|brief|recap|summarize|it|this|these|\s|[.!])+$/i;

const compactSku = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9+]/g, "");

/**
 * Build regex-safe matchers for the active domain's product catalog.
 */
export function buildModelRules(products = []) {
  return products.map((p) => {
    const opts = [p.sku, p.name, ...(p.aliases || [])].filter(Boolean);
    const words = Array.from(new Set(opts.map(compactSku).filter(Boolean))).sort(
      (a, b) => b.length - a.length
    );
    const pattern = words
      .map((w) => w.split("").map(escapeRegex).join("[ -]?"))
      .join("|");
    return [p.sku, new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9+])`, "gi")];
  });
}

/**
 * Parse Chinese and English relative/absolute date expressions directly on NFKC text.
 * Supports: "2026年2月", "2026-02", "近 7 天", "过去30天", "last 14 days", "上周", "this month", etc.
 */
export function parseDateRange(raw, now = new Date()) {
  const q = String(raw || "").normalize("NFKC");
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const day = 86400000;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);

  const span = q.match(
    /(?:近|过去|最近|此前|past|last)\s*(\d{1,3}|七|三十|十四|两|二|一)\s*(天|日|周|days?|weeks?)/i
  );
  if (span) {
    const numMap = { "七": 7, "三十": 30, "十四": 14, "两": 2, "二": 2, "一": 1 };
    const rawNum = Number(span[1]) || numMap[span[1]] || 1;
    const n = Math.max(1, Math.min(365, rawNum)) * (/周|week/i.test(span[2]) ? 7 : 1);
    return [iso(today - (n - 1) * day), iso(today)];
  }

  if (/上个?月|last month|previous month/i.test(q)) {
    return [
      iso(Date.UTC(now.getFullYear(), now.getMonth() - 1, 1)),
      iso(Date.UTC(now.getFullYear(), now.getMonth(), 0))
    ];
  }
  if (/本月|这个月|this month/i.test(q)) {
    return [iso(Date.UTC(now.getFullYear(), now.getMonth(), 1)), iso(today)];
  }
  if (/昨天|yesterday/i.test(q)) {
    return [iso(today - day), iso(today - day)];
  }

  const last = /上周|last week/i.test(q);
  const thisWeek = /本周|这周|this week/i.test(q);
  if (last || thisWeek) {
    const mon = today - ((now.getDay() + 6) % 7) * day;
    return [iso(last ? mon - 7 * day : mon), iso(last ? mon - day : today)];
  }
  if (/周报|每周|weekly/i.test(q)) {
    return [iso(today - 6 * day), iso(today)];
  }
  if (/今天|今日|today/i.test(q)) {
    return [iso(today), iso(today)];
  }

  const month = q.match(/(20\d\d)\s*[年/-]\s*(\d{1,2})\s*(?:月|\b)/);
  if (month && +month[2] >= 1 && +month[2] <= 12) {
    return [
      iso(Date.UTC(+month[1], +month[2] - 1, 1)),
      iso(Date.UTC(+month[1], +month[2], 0))
    ];
  }

  const year = q.match(/\b(20\d\d)\b/);
  if (year) return [`${year[1]}-01-01`, `${year[1]}-12-31`];

  return null;
}

/**
 * Phrase-level negation splitter.
 * Extracts only the negated target token/brand/media without swallowing subsequent subjects.
 */
export function splitNegation(text, domain = {}) {
  const negative = [];
  const brandAlternation = Object.keys(domain.brands || {})
    .filter((k) => /^[a-z0-9 -]+$/i.test(k))
    .sort((a, b) => b.length - a.length)
    .map((k) => escapeRegex(k).replace(/\\ /g, "[ -]?"))
    .join("|");

  const enTargets = [
    brandAlternation,
    "youtube|yt|instagram|ig|tiktok|tt|facebook|fb|blogs?|videos?|reels?|shorts?|clips?|products?|catalog|competitors?|radar|[a-z]{1,4}\\d?-?\\d{3,4}[a-z]{0,4}"
  ]
    .filter(Boolean)
    .join("|");

  const enNegRe = new RegExp(
    `\\b(?:exclude|excluding|without|skip|not|no)\\s+(${enTargets})\\b`,
    "gi"
  );

  let positive = text.replace(enNegRe, (_, target) => {
    negative.push(target);
    return " ";
  });

  positive = positive.replace(
    /(?:不要|不用|不想看|别查|别看|不需要|不包括?|不含|排除|去掉|忽略|过滤掉)\s*([^，,。;；！!?？\n\s]+(?:\s+pro)?)/gi,
    (_, target) => {
      negative.push(target);
      return " ";
    }
  );

  return {
    positive: positive.replace(/\s+/g, " ").trim(),
    neg: negative.join(" ").trim(),
    negative
  };
}

function stripCompetitorSkus(text, competitorSkus = []) {
  return competitorSkus.reduce(
    (acc, rx) => acc.replace(new RegExp(rx.source, "gi"), " "),
    text
  );
}

/**
 * Deterministic local NLU parser (Tier 3).
 */
export function parseFallback(input, options = {}) {
  const domain = options.domain || {};
  const products = domain.products || [];
  const brandRules = domain.brandRules || [];
  const topicRules = domain.topicRules || [];
  const specTopics = domain.specTopics || [];
  const competitorSkus = domain.competitorSkus || [];
  const exactLookup = options.exactLookup || (() => []);
  const modelRules = buildModelRules(products);

  const normalized = String(input || "").normalize("NFKC").trim();
  const explicitBrief = /^\/brief(?:\s|$)|\bbrief\b/i.test(normalized);
  const q = normalized.replace(/^\/brief\s*/i, "").trim();

  // 1) Extract date range BEFORE inserting spaces between CJK and digits
  const range = parseDateRange(q, options.now);

  // 2) Split negated constraints from positive query
  const { positive: posRaw, neg, negative } = splitNegation(q, domain);
  const positive = posRaw
    .replace(/\s+/g, " ")
    .replace(/([\u3400-\u9fff])(?=[a-z])/gi, "$1 ")
    .replace(/([a-z0-9])(?=[\u3400-\u9fff])/gi, "$1 ")
    .trim();

  // 3) Extract entities with competitor SKU isolation
  const extractBrands = (s) =>
    uniq(brandRules.filter(([, rx]) => rx.test(s)).map(([name]) => name));
  const extractChannels = (s) =>
    uniq(CHANNEL_RULES.filter(([, rx]) => rx.test(s)).map(([name]) => name));
  const extractModels = (s) => {
    const cleanForOwn = stripCompetitorSkus(s, competitorSkus);
    const hits = [];
    for (const [sku, rx] of modelRules) {
      rx.lastIndex = 0;
      if (rx.test(cleanForOwn)) hits.push(sku);
    }
    return uniq(hits);
  };
  const extractTopics = (s) => {
    const out = [];
    for (const [rx, topic] of topicRules) {
      if (rx.test(s)) out.push(topic);
    }
    return uniq(out);
  };

  const exclBrands = extractBrands(neg);
  const exclChannels = extractChannels(neg);
  const exclSkus = extractModels(neg);
  const exclTopics = extractTopics(neg);

  const brands = extractBrands(positive).filter((x) => !exclBrands.includes(x));
  const channels = extractChannels(positive).filter((x) => !exclChannels.includes(x));
  const models = extractModels(positive).filter((x) => !exclSkus.includes(x));
  const topics = extractTopics(positive).filter((x) => !exclTopics.includes(x));

  // 4) Ambiguous own-SKU shorthand detection (only interrupts if real candidates exist)
  const unclear = [];
  if (domain.ambiguousSkuPattern && products.length) {
    const cleanForUnclear = stripCompetitorSkus(positive, competitorSkus);
    const pat = new RegExp(domain.ambiguousSkuPattern.source, "gi");
    for (const m of cleanForUnclear.matchAll(pat)) {
      const token = m[0];
      const before = cleanForUnclear.slice(Math.max(0, m.index - 18), m.index);
      const after = cleanForUnclear.slice(m.index + token.length, m.index + token.length + 12);
      // Skip numbers used in pricing/currency contexts (e.g. "under 500", "$500", "500元")
      if (
        /^\d+$/.test(token) &&
        (/(?:under|below|over|around|above|budget|usd|\$|￥|¥|以内|以下|左右)\s*$/i.test(before) ||
          /^\s*(?:usd|dollars?|元|块|以内|以下)/i.test(after))
      ) {
        continue;
      }
      const tokenCompact = compactSku(token);
      if (
        exactLookup(token).length ||
        models.some((sku) => compactSku(sku) === tokenCompact)
      ) {
        continue;
      }
      const candidates = products
        .map((p) => p.sku)
        .filter((sku) => compactSku(sku).includes(tokenCompact));
      if (candidates.length) {
        unclear.push({ raw: token, matches: uniq(candidates) });
      }
    }
  }

  // 5) Intent routing rules
  const competitorRe =
    /隔壁|友商|对家|同行|别家|竞品|竞对|竞争对手|对手|competition|competitors?|rivals?|radar/i;
  const contentRe =
    /发过|做过|拍过|上线过|发了|发的|以前发|之前发|历史素材|历史内容|旧素材|帖子|视频|短片|社媒|文案|社交媒体|内容|\b(?:reels?|shorts?|posts?|footage|content|videos?|posted|clips?)\b/i;
  const catalogRe =
    /产品参数|机型|有啥功能|能干什么|规格|型号|卖点|参数|配置|产品特点|功能|产品对比|\b(?:features?|specs?|specifications?|selling points?|catalog)\b/i;
  const briefRe =
    /给红人|给达人|怎么拍|如何拍|拍摄|脚本|分镜|开场|开头|镜头|创意|提纲|选题策划|红人合作|\b(?:opening|hook|creator|shoot|shot list|storyboard|filming|brief)\b/i;

  const hooksExplicit =
    /\b(?:opening|hook)\b|开场(?:创意|建议)?/i.test(positive) &&
    !REPORT_CUE_RE.test(normalized) &&
    !briefRe.test(neg);
  const storyboardExplicit =
    /\b(?:shot list|storyboard)\b|分镜(?:脚本|建议)?/i.test(positive) &&
    !REPORT_CUE_RE.test(normalized) &&
    !briefRe.test(neg);
  const templates =
    /邮件签名|邮箱签名|签名设置|模板指南|\b(?:email signature|templates?)\b/i.test(positive);
  const analytics =
    /使用情况|使用统计|使用数据|用量|使用次数|\busage\b|\banalytics\b/i.test(positive) &&
    !models.length &&
    !brands.length &&
    !topics.length &&
    !channels.length;

  const featured = /主推|featured|flagship/i.test(positive);
  const price = /价[格钱]|多少钱|售价|\b(?:prices?|pricing|cost)\b/i.test(positive);
  const all = /综合|全站|全局|所有板块|\bstudio\b|cross.agent|all agents/i.test(positive);
  const video = /视频|短片|\b(?:videos?|reels?|shorts?|clips?)\b/i.test(positive);
  const blockedVideo = /视频|短片|\b(?:videos?|reels?|shorts?|clips?)\b/i.test(neg);
  const brief = (explicitBrief || briefRe.test(positive)) && !briefRe.test(neg);

  let competitor = Boolean(brands.length) || competitorRe.test(positive);
  if (price && (models.length || featured) && !brands.length && !competitorRe.test(positive)) {
    competitor = false;
  }

  const ownAliases = (domain.ownBrandAliases || ["我们", "我司", "自家", "our"]).map(escapeRegex);
  const ownRe = new RegExp(`(?:${ownAliases.join("|")})`, "i");
  const rivalOnly = competitor && !models.length && !ownRe.test(positive);

  let content =
    (!rivalOnly &&
      !hooksExplicit &&
      !storyboardExplicit &&
      (contentRe.test(positive) ||
        channels.length > 0 ||
        (topics.some((t) => !specTopics.includes(t)) && !catalogRe.test(positive)) ||
        (brief && models.length > 0))) ||
    all;

  let catalog =
    featured ||
    catalogRe.test(positive) ||
    (models.length > 0 && (!content || brief || all)) ||
    (all && !range);

  if (!catalog && !content && !competitor && range) {
    content = true;
    competitor = true;
  }
  if (all) competitor = true;

  // Apply negative scope exclusions
  if (catalogRe.test(neg) || /产品|\bcatalog\b/i.test(neg)) catalog = false;
  if (
    competitorRe.test(neg) ||
    (exclBrands.length && !brands.length && !competitorRe.test(positive) && !all)
  ) {
    competitor = false;
  }
  if (
    (contentRe.test(neg) && !channels.includes("Blog") && !/博客|文章|\bblog\b/i.test(positive)) ||
    (exclChannels.length && !channels.length && !contentRe.test(positive) && !all)
  ) {
    content = false;
  }
  if (
    /只(?:要|看|查|保留).{0,16}(?:卖点|功能|参数|规格)|(?:features?|specs?) only/i.test(positive) &&
    !channels.length &&
    !contentRe.test(positive)
  ) {
    content = false;
    competitor = false;
    catalog = true;
  }

  // Standalone product overview (e.g. typing just "NX500P" or "NX500P camping")
  const one =
    models.length === 1 &&
    !negative.length &&
    !all &&
    !brands.length &&
    !range &&
    !unclear.length &&
    !price &&
    !catalogRe.test(positive) &&
    !brief;
  const editorial = topics.length > 0 && !topics.some((x) => specTopics.includes(x));
  const residual = modelRules.length
    ? positive
        .replace(new RegExp(modelRules.map(([, rx]) => rx.source).join("|"), "gi"), " ")
        .replace(/[\s,，。!?？、·:+：/和的]+/g, "")
    : positive;
  const overview = one && (!residual || editorial);
  if (overview) {
    catalog = true;
    content = true;
  }

  const hooks = hooksExplicit || (brief && !hooksExplicit && !storyboardExplicit);
  const storyboard = storyboardExplicit || (brief && !hooksExplicit && !storyboardExplicit);

  const multi = [catalog, content, competitor].filter(Boolean).length > 1;
  const auto = Boolean(
    positive &&
      !analytics &&
      !templates &&
      (overview ||
        featured ||
        explicitBrief ||
        REPORT_CUE_RE.test(normalized) ||
        CONTEXT_FOLLOWUP_RE.test(q) ||
        multi ||
        unclear.length ||
        channels.length > 1 ||
        models.length > 1 ||
        topics.length > 1 ||
        brands.length > 1 ||
        negative.length ||
        (range && (content || competitor)) ||
        (brief && (models.length || topics.length || brands.length)))
  );

  const flags = { catalog, content, competitor, hooks, storyboard, templates, analytics };
  const agents = CANONICAL_AGENTS.filter((a) => Boolean(flags[a]));

  return {
    q,
    positive,
    neg,
    overview,
    featured,
    price,
    models,
    channels,
    brands,
    topics,
    range,
    brief,
    ...flags,
    agents,
    unclear,
    auto,
    all,
    video,
    blockedVideo,
    isContextFollowup: CONTEXT_FOLLOWUP_RE.test(q),
    excluded: {
      channel: exclChannels,
      topic: exclTopics,
      brand: exclBrands,
      sku: exclSkus
    },
    engine: "fallback-rules"
  };
}

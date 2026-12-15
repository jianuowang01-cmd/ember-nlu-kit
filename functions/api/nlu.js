/**
 * functions/api/nlu.js — Optional Tier 1 Cloudflare Pages Function (Workers AI)
 *
 * Maps automatically to POST /api/nlu when deployed on Cloudflare Pages with an AI binding.
 * - Zero login required on the client; zero model download on mobile
 * - Strictly outputs structured Intent JSON (never fabricates product specs or links)
 * - Built-in Origin allowlist, per-IP rate limiting, and clean fallback signaling
 */

const ALLOWED_ORIGINS = [
  "http://localhost:8788",
  "http://127.0.0.1:8788"
  // Add your production domain(s) before deploying:
  // "https://your-studio.pages.dev"
];

const MODEL_ID = "@cf/meta/llama-3.2-3b-instruct";
const RATE_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 25;
const ipHits = new Map();

// Customize this prompt with your own canonical agents, brands, and SKUs
const SYSTEM_PROMPT = `You are a structured NLU router for a static knowledge workspace.
Return ONLY a single valid JSON object. No markdown fences, no commentary.

Valid agents:
- "catalog": Product specs, features, prices, accessories
- "content": Historical social media posts, videos, reels, articles
- "competitor": Competitor radar, rival pricing, promos, launches
- "hooks": Creative opening hooks
- "storyboard": Shot lists / filming storyboards
- "templates": Reusable templates and setup guides
- "analytics": Workspace usage metrics

Canonical channels: "YouTube", "Instagram", "TikTok", "Facebook", "Blog"

Rules:
- Never confuse years (e.g. 2025, 2026) or prices with product SKUs.
- Put excluded items (不要/排除/without/not/no) inside "exclude", never in positive arrays.
- If the user asks for a creator brief, filming plan, or /brief, set "brief": true.

Output JSON schema:
{
  "agents": [],
  "models": [],
  "brands": [],
  "channels": [],
  "topics": [],
  "exclude": { "brands": [], "channels": [], "models": [], "topics": [], "video": false },
  "dateRange": null,
  "brief": false,
  "price": false,
  "featured": false
}`;

function corsHeaders(origin) {
  const allow = !origin || ALLOWED_ORIGINS.includes(origin) ? origin || "*" : "";
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    Vary: "Origin"
  };
  if (allow) {
    headers["Access-Control-Allow-Origin"] = allow;
    headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return headers;
}

function checkRateLimit(ip) {
  const now = Date.now();
  const rec = ipHits.get(ip);
  if (!rec || now - rec.start > RATE_WINDOW_MS) {
    ipHits.set(ip, { start: now, count: 1 });
    return true;
  }
  rec.count += 1;
  return rec.count <= RATE_LIMIT_MAX;
}

export async function onRequestOptions({ request }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return new Response("Forbidden", { status: 403 });
  }
  return new Response(null, { status: 204, headers: corsHeaders(origin) });
}

export async function onRequestPost({ request, env }) {
  const origin = request.headers.get("Origin") || "";
  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return new Response(JSON.stringify({ ok: false, error: "Origin not allowed" }), {
      status: 403,
      headers: { "Content-Type": "application/json" }
    });
  }

  const headers = corsHeaders(origin);
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  if (!checkRateLimit(ip)) {
    return new Response(JSON.stringify({ ok: false, fallback: true, reason: "rate_limited" }), {
      status: 429,
      headers
    });
  }

  let payload;
  try {
    payload = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, error: "Invalid JSON" }), {
      status: 400,
      headers
    });
  }

  const q = String(payload?.q || "").trim().slice(0, 600);
  if (!q) {
    return new Response(JSON.stringify({ ok: false, error: "Empty query" }), {
      status: 400,
      headers
    });
  }

  if (!env?.AI?.run) {
    return new Response(
      JSON.stringify({ ok: false, fallback: true, reason: "ai_binding_missing" }),
      { status: 200, headers }
    );
  }

  const today = new Date().toISOString().slice(0, 10);

  try {
    const aiResp = await env.AI.run(MODEL_ID, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Today is ${today}. User query: ${q}` }
      ],
      max_tokens: 260,
      temperature: 0.1
    });

    const rawText = String(aiResp?.response || "").trim();
    const cleaned = rawText
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) {
      return new Response(
        JSON.stringify({ ok: false, fallback: true, reason: "non_json_output" }),
        { status: 200, headers }
      );
    }

    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    return new Response(
      JSON.stringify({ ok: true, engine: "workers-ai", model: MODEL_ID, plan: parsed }),
      { status: 200, headers }
    );
  } catch {
    return new Response(
      JSON.stringify({ ok: false, fallback: true, reason: "inference_error" }),
      { status: 200, headers }
    );
  }
}

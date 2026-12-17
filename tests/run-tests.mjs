/**
 * tests/run-tests.mjs — Automated Regression Suite for Ember NLU Kit
 *
 * Verifies 14 core behaviors across deterministic NLU, entity normalization,
 * negation safety, competitor SKU isolation, fullwidth clarification,
 * schema firewalling, and on-demand offline HTML bundling.
 */

import { createEmberNLU } from "../src/ember-nlu.js";
import { sanitizePlan, replaceUnclearToken, brandKey } from "../src/schema.js";
import { buildOfflineHtml } from "../src/lazy-loader.js";
import { tryChromeBuiltInAI } from "../src/semantic-router.js";
import { getEmberConfig } from "../config.js";
import { DEMO_DOMAIN } from "../examples/demo-domain.js";

const fixedNow = new Date("2026-03-15T12:00:00Z");
const nlu = createEmberNLU({ domain: DEMO_DOMAIN, now: fixedNow });

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}\n      ${err.message}`);
  }
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg || "Assertion failed");
}

function assertEq(actual, expected, label) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    throw new Error(`${label || "Mismatch"}: expected ${e}, got ${a}`);
  }
}

test("1. Canonical brand normalization (Peak-Line -> PeakLine)", () => {
  const plan = nlu.parseSync("Peak-Line report");
  assertEq(plan.brands, ["PeakLine"], "brands");
  assert(plan.competitor === true, "competitor should be true");
  assertEq(brandKey("Peak-Line"), brandKey("PeakLine"), "brandKey");
});

test("2. Brand exclusion normalization (exclude Peak-Line)", () => {
  const plan = nlu.parseSync("competitor report exclude Peak-Line");
  assertEq(plan.excluded.brand, ["PeakLine"], "excluded brand");
  assertEq(plan.brands, [], "positive brands should not contain PeakLine");
});

test("3. Chinese year-month date parsing before spacing (2026年2月视频)", () => {
  const plan = nlu.parseSync("2026年2月视频");
  assertEq(plan.range, ["2026-02-01", "2026-02-28"], "date range");
  assert(plan.video === true, "video flag");
  assert(plan.content === true, "content agent");
});

test("4. Chinese relative span date parsing (近 7 天竞品动态)", () => {
  const plan = nlu.parseSync("近 7 天竞品动态");
  assertEq(plan.range, ["2026-03-09", "2026-03-15"], "7-day range");
  assert(plan.competitor === true, "competitor agent");
});

test("5. Competitor SKU isolation (ApexSound Aero E-420 does not collide with LX420)", () => {
  const plan = nlu.parseSync("ApexSound Aero E-420");
  assertEq(plan.brands, ["ApexSound"], "brand");
  assertEq(plan.models, [], "own models must remain empty");
  assertEq(plan.unclear, [], "must not trigger false unclear");
  assert(plan.competitor === true, "competitor agent");
});

test("6. Year and price numbers do not trigger false unclear SKU prompts", () => {
  const p1 = nlu.parseSync("YouTube 2026 under 500");
  assertEq(p1.channels, ["YouTube"], "channel");
  assertEq(p1.range, ["2026-01-01", "2026-12-31"], "year range");
  assertEq(p1.unclear, [], "no false unclear on 'under 500'");
  const p2 = nlu.parseSync("ApexSound 2026");
  assertEq(p2.unclear, [], "no false unclear on year");
});

test("7. Explicit /brief command triggers multi-agent creator brief", () => {
  const plan = nlu.parseSync("/brief NX500P camping");
  assert(plan.brief === true, "brief flag");
  assertEq(plan.models, ["NX500P"], "model");
  assert(plan.catalog && plan.content && plan.hooks && plan.storyboard, "multi-agent brief routing");
});

test("8. Phrase-level English negation does not swallow following SKU (no video NX500P)", () => {
  const plan = nlu.parseSync("no video NX500P");
  assert(plan.blockedVideo === true, "blockedVideo");
  assertEq(plan.models, ["NX500P"], "NX500P preserved");
  assert(plan.catalog === true, "catalog preserved");
  assert(plan.content === false, "content suppressed by no video");
});

test("9. Phrase-level English negation preserves price query (not peakline prices)", () => {
  const plan = nlu.parseSync("not peakline prices");
  assertEq(plan.excluded.brand, ["PeakLine"], "excluded PeakLine");
  assert(plan.price === true, "price preserved");
});

test("10. Fullwidth ambiguous shorthand triggers clarify and NFKC-safe replacement avoids loops", () => {
  const plan = nlu.parseSync("５００");
  assertEq(plan.unclear.length, 1, "unclear count");
  assertEq(plan.unclear[0].matches, ["NX500P", "NX500"], "candidates");
  const replaced = replaceUnclearToken("５００", plan.unclear[0].raw, "NX500P");
  assertEq(replaced, "NX500P", "NFKC replacement");
  const nextPlan = nlu.parseSync(replaced);
  assertEq(nextPlan.unclear, [], "no second clarify loop");
  assertEq(nextPlan.models, ["NX500P"], "resolved SKU");
});

test("11. Multi-turn context follow-up detection", () => {
  const pZh = nlu.parseSync("帮我总结一下");
  const pEn = nlu.parseSync("please summarize this");
  assert(pZh.isContextFollowup === true, "zh followup");
  assert(pEn.isContextFollowup === true, "en followup");
});

test("12. Schema firewall enforces exclusion precedence over LLM output", () => {
  const base = nlu.parseSync("competitor report exclude Peak-Line");
  const merged = sanitizePlan(
    { agents: ["competitor"], brands: ["Peak-Line", "ApexSound"] },
    base,
    "mock-llm",
    DEMO_DOMAIN
  );
  assertEq(merged.brands, ["ApexSound"], "PeakLine filtered out by exclusion");
  assertEq(merged.excluded.brand, ["PeakLine"], "excluded preserved");
  assertEq(merged.engine, "mock-llm", "engine tag");
});

test("13. Regex-safe SKU handling (special character '+' in SKU)", () => {
  const customDomain = {
    ...DEMO_DOMAIN,
    products: [{ sku: "NX500+", name: "Nova X500+" }]
  };
  const customNlu = createEmberNLU({ domain: customDomain, now: fixedNow });
  const plan = customNlu.parseSync("NX500+ specs");
  assertEq(plan.models, ["NX500+"], "escaped + SKU");
});

test("14. On-demand offline HTML packager safely escapes closing tags", () => {
  const html = buildOfflineHtml({
    shellTemplate: "<html><body><!--__INLINE_DATASETS__--></body></html>",
    datasets: { catalog: [{ title: "</script><img src=x>" }] }
  });
  assert(!html.includes("</script><img"), "must escape '<' inside JSON script block");
  assert(html.includes("\\u003c/script>"), "escaped sequence present");
});

test("15. Tier 2B browser semantic model defaults to opt-in (false)", () => {
  assert(getEmberConfig().enableBrowserSemantic === false, "enableBrowserSemantic should default to false");
});

// Async test 16: Chrome Built-in AI isolates per-query sessions via clone() + destroy()
try {
  let cloned = 0;
  let destroyed = 0;
  globalThis.window = {
    LanguageModel: {
      availability: async () => "available",
      create: async () => ({
        clone: async () => {
          cloned += 1;
          return {
            prompt: async () => '{"agents":["catalog"]}',
            destroy() {
              destroyed += 1;
            }
          };
        }
      })
    }
  };
  const r1 = await tryChromeBuiltInAI("check specs", { enableChromeBuiltInAI: true }, DEMO_DOMAIN);
  const r2 = await tryChromeBuiltInAI("check price", { enableChromeBuiltInAI: true }, DEMO_DOMAIN);
  assertEq(r1?.agents, ["catalog"], "first isolated prompt");
  assertEq(r2?.agents, ["catalog"], "second isolated prompt");
  assert(cloned === 2 && destroyed === 2, `expected 2 cloned & 2 destroyed sessions, got ${cloned}/${destroyed}`);
  passed += 1;
  console.log("PASS  16. Chrome Built-in AI clones & destroys an isolated session per query");
} catch (err) {
  failed += 1;
  console.error(`FAIL  16. Chrome Built-in AI session isolation\n      ${err.message}`);
} finally {
  delete globalThis.window;
}

console.log(`\nSummary: ${passed} passed, ${failed} failed`);
if (failed > 0 && typeof process !== "undefined") process.exit(1);

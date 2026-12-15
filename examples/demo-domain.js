/**
 * examples/demo-domain.js — 100% Fictional Sample Domain ("NovaGear")
 *
 * Replace this file with your own product catalog, competitor list, channels,
 * and topic dictionary to adapt Ember NLU to any industry or internal workspace.
 */

export const DEMO_DOMAIN = {
  workspaceName: "NovaGear Demo Studio",
  ownBrandAliases: ["novagear", "nova gear", "我们", "我司", "自家", "品牌方", "our"],

  // Canonical own-brand product catalog (100% fictional SKUs)
  products: [
    { sku: "NX500P", name: "Nova X500 Pro", aliases: ["NX-500 Pro", "NX500Pro", "X500P"] },
    { sku: "NX500", name: "Nova X500", aliases: ["NX-500", "X500"] },
    { sku: "NX300", name: "Nova X300", aliases: ["NX-300", "X300"] },
    { sku: "LX420", name: "Lumen 420", aliases: ["LX-420"] },
    { sku: "LX400", name: "Lumen 400", aliases: ["LX-400"] },
    { sku: "PX210", name: "Pulse 210", aliases: ["PX-210"] },
    { sku: "PX210A", name: "Pulse 210 Air", aliases: ["PX-210 Air", "P210A"] }
  ],

  // Canonical competitor brands (keys are lowercased/compacted aliases -> canonical display name)
  // Notice how "peak-line" / "peak line" / "peakline" all normalize to "PeakLine".
  brands: {
    apexsound: "ApexSound",
    "apex sound": "ApexSound",
    "顶点音频": "ApexSound",
    peakline: "PeakLine",
    "peak-line": "PeakLine",
    "peak line": "PeakLine",
    "峰线": "PeakLine",
    trailcraft: "TrailCraft",
    "trail craft": "TrailCraft",
    velotech: "VeloTech",
    northstar: "NorthStar"
  },

  // Regex patterns for competitor brand matching in free text
  brandRules: [
    ["ApexSound", /apex\s*sound|顶点音频/i],
    ["PeakLine", /peak[ -]?line|峰线/i],
    ["TrailCraft", /trail\s*craft/i],
    ["VeloTech", /velo\s*tech/i],
    ["NorthStar", /north\s*star/i]
  ],

  // Competitor SKU patterns to isolate BEFORE matching own SKUs
  // Example: "Aero E-420" belongs to a rival and must NOT collide with own "LX420".
  competitorSkus: [
    /aero\s+e-?420/i,
    /sonic\s+s-?500/i,
    /ridge\s+pro\s+\d{3}/i,
    /\btr-\d{4}[a-z]?\b/i,
    /\bvt\d{4}[a-z]*\b/i
  ],

  // Pattern for ambiguous own-SKU shorthand that should trigger clarification (e.g., "500" or "nx500x")
  ambiguousSkuPattern: /\b(?:500p?|210a?|[nlp]x-?\d{3}[a-z]{0,3})\b/gi,

  // Topic & campaign taxonomy (bilingual)
  topicRules: [
    [/防水|waterproof|ipx\d/i, "waterproof"],
    [/续航|电池|battery/i, "battery"],
    [/蓝牙|bluetooth/i, "bluetooth"],
    [/降噪|anc|noise\s*cancel/i, "anc"],
    [/开箱|unboxing/i, "unboxing"],
    [/测评|评测|review/i, "review"],
    [/露营|户外|camping|outdoor/i, "camping"],
    [/黑五|黑色星期五|black friday/i, "black friday"],
    [/假日|节日|holiday/i, "holiday"],
    [/抽奖|giveaway/i, "giveaway"],
    [/新品发布|launch/i, "launch"]
  ],

  // Technical spec topics (used to distinguish catalog lookups from editorial content lookups)
  specTopics: ["waterproof", "battery", "bluetooth", "anc"],

  // Semantic prototypes for Tier 2B (Transformers.js multilingual-e5-small)
  routePrototypes: {
    catalog: [
      "query: Product features, hardware specifications, battery life, waterproof rating, price, accessories",
      "query: 产品卖点、型号参数、续航时间、防水等级、官方售价、硬件规格、配件信息"
    ],
    content: [
      "query: Past social media posts, YouTube videos, TikTok clips, Instagram reels, unboxing reviews, blog articles",
      "query: 以前发过的视频、历史素材、社媒帖子、开箱测评、官网博客文章、发过什么内容"
    ],
    competitor: [
      "query: Competitor radar, rival brands prices, promotions, product launches, market monitoring",
      "query: 竞品动态、友商价格、竞争对手促销折扣、同行新品和视频监控"
    ],
    brief: [
      "query: Creator brief, filming plan, video script, storyboard, opening hook, influencer collaboration ideas",
      "query: 给红人的拍摄简报、达人合作方案、视频选题策划、开场创意、分镜脚本、怎么拍"
    ],
    templates: [
      "query: Email signature template, brand asset kit, setup guide",
      "query: 邮件签名设置、模板规范、操作指南"
    ],
    analytics: [
      "query: Workspace usage statistics, page views, downloads, most active module counts",
      "query: 工作台使用情况统计、页面访问量、下载次数、使用频次"
    ]
  },

  // Mock records used only by the interactive demo/index.html playground
  sampleRecords: {
    catalog: [
      { sku: "NX500P", title: "Nova X500 Pro Flagship Speaker", price: "$249", highlights: "IP68 waterproof, 36h battery, Bluetooth 5.4, dual-driver studio tuning" },
      { sku: "NX500", title: "Nova X500 Portable Speaker", price: "$179", highlights: "IP67 waterproof, 24h battery, Bluetooth 5.3, compact rugged shell" },
      { sku: "LX420", title: "Lumen 420 Camp Lantern", price: "$89", highlights: "1200 lumens, warm-to-cool stepless dimmer, USB-C power bank" },
      { sku: "PX210A", title: "Pulse 210 Air Earbuds", price: "$129", highlights: "Hybrid ANC, 42g case, multipoint Bluetooth" }
    ],
    content: [
      { id: "C-101", sku: "NX500P", channel: "YouTube", date: "2026-02-18", type: "video", topic: "waterproof", title: "NX500 Pro Underwater Stress Test & Sound Comparison" },
      { id: "C-102", sku: "NX500P", channel: "TikTok", date: "2026-02-09", type: "video", topic: "camping", title: "30-Second Campsite Audio Setup with NX500 Pro" },
      { id: "C-103", sku: "LX420", channel: "Instagram", date: "2026-01-22", type: "post", topic: "camping", title: "Winter Night Camp Lighting Guide" },
      { id: "C-104", sku: "NX500", channel: "Blog", date: "2026-02-14", type: "article", topic: "review", title: "How We Tuned Bass Response for Open-Air Environments" }
    ],
    competitor: [
      { id: "R-201", brand: "PeakLine", date: "2026-02-20", channel: "YouTube", title: "PeakLine Spring Promo — 15% Off Outdoor Series ($219)" },
      { id: "R-202", brand: "ApexSound", date: "2026-02-11", channel: "Blog", title: "ApexSound Aero E-420 Retail Launch at $199" },
      { id: "R-203", brand: "TrailCraft", date: "2026-01-30", channel: "Instagram", title: "TrailCraft TR-9040S Bundle Campaign" }
    ]
  }
};

# Ember NLU Kit

**一套免登录、静态优先的五层轻量 NLU 与按需分片工作台架构参考（零后端、零幻觉、开箱即跑）。**

[English](./README.md) | 简体中文

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Zero Runtime Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](#目录结构)
[![Static First](https://img.shields.io/badge/hosting-static%20first-orange.svg)](#1-单文件到静态分片的性能优化14-mb--153-kb)
[![在线试验台](https://img.shields.io/badge/在线体验-NLU试验台-2563eb.svg)](https://jianuowang01-cmd.github.io/ember-nlu-kit/demo/)
[![交互式架构图](https://img.shields.io/badge/在线查看-五层交互架构图-16a34a.svg)](https://jianuowang01-cmd.github.io/ember-nlu-kit/docs/architecture.html)

> **在线体验（GitHub Pages）**：
> - [交互式 NLU 试验台（`demo/`）](https://jianuowang01-cmd.github.io/ember-nlu-kit/demo/)
> - [五层交互式架构可视化页（`docs/architecture.html`）](https://jianuowang01-cmd.github.io/ember-nlu-kit/docs/architecture.html)
>
> **`v1.1` 更新概要**：修复 Chrome 内置 AI 单 Session 复用串话问题（改为按次 `clone()` + `destroy()`）；将 Tier 2B 浏览器语义模型默认改为 `false`（支持通过 `window.EMBER_NLU_CONFIG` 显式开启，避免冷启动超时与流量消耗）；修正 `_headers` 补全 `/config.js` 与 `/src/*` 校验头；自动化回归测试扩展至 16 项。*（旧版 `v1.0` 已通过 Git Tag 永久留存。）*

---

## 为什么做这套架构？

很多内部知识库、品牌内容工作台或产品运营工具，最早往往从一个单文件 HTML 原型或远程大模型问答壳子起步，但在真实上线后普遍会遇到三个痛点：

1. **单文件 HTML 体积失控**：把几百条数据与内嵌 Base64 图片全部打进首页，动辄 **14 MB**，首次打开极慢。
2. **纯黑盒大模型不可控**：直接让大模型回答容易编造产品参数、售价和链接（幻觉），还需要登录、配置 Key 和承担持续 API 费用。
3. **简单关键词规则漏洞百出**：中英混杂日期（`2026年2月`、`近 7 天`）、带连字符品牌名（`Peak-Line` vs `PeakLine`）、短语级否定（`no video NX500P`）、竞品与本品型号撞号等问题经常导致误判或返回空结果。

**Ember NLU Kit** 的核心设计原则只有一句话：

> **轻量语言模型只负责「听懂意图 → 吐出受 Schema 约束的 Intent JSON」；所有真实查库全部交给本地确定性按需分片数据完成——免登录、零幻觉、首屏秒开、随时可平滑升级。**

---

## 四大核心架构思路

### 1. 单文件到静态分片的性能优化（`14 MB → 153 KB`）

在不引入任何数据库和运维服务器的前提下，将早期单文件 HTML 架构演进为高性能纯静态站点：

| 优化维度 | 优化前（单文件 HTML） | 优化后（静态分片架构） | 本仓库参考实现 |
|---|---:|---:|---|
| 首页 HTML 体积 | **14.03 MB**（传输 ~9.9 MB） | **153 KB**（降幅 **98.9%**） | 首页与数据彻底解耦 |
| 业务数据集 | 全量内联进首页 `<script>` | 拆为 `/data/*.json?v=<hash>` 查询时按需拉取 | [`src/lazy-loader.js`](./src/lazy-loader.js) |
| 素材封面图 | 数百张 Base64 图片内联在首页 | 拆为独立静态图 + 原生 `loading="lazy"` | 永久不可变缓存 |
| 浏览器 AI 模型 | 页面启动自动预加载，与首屏抢带宽 | **使用时再按需加载**，带严格超时兜底 | [`src/ember-nlu.js`](./src/ember-nlu.js) |
| 离线 HTML 下载 | 强迫每次访问都背着全量包 | **仅在点击下载时动态组装**完整离线文件 | `buildOfflineHtml()` |
| 静态资源缓存 | 每次更新全量重下 | 版本哈希 + [`_headers`](./_headers) 分层缓存 | 兼容 Cloudflare Pages / Netlify |

---

### 2. 零登录浏览器端五层轻量 NLU 架构与完整流程图

你也可以直接在线打开 [五层交互式架构可视化页](https://jianuowang01-cmd.github.io/ember-nlu-kit/docs/architecture.html)（或本地打开 [`docs/architecture.html`](./docs/architecture.html)，零外部依赖，支持中英文一键切换），点击示例问句动态高亮每一层流转路径：

```mermaid
flowchart TD
    U["L1 用户输入（命令栏 / 多轮对话）"] --> T3["L2 · Tier 3 本地确定性引擎先跑（0ms）<br/>src/fallback-rules.js<br/>NFKC日期 · 短语否定 · 竞品SKU隔离 · 歧义检测"]

    T3 --> API_CHK{"是否配置了 Tier 1<br/>apiEndpoint？"}
    API_CHK -->|是| T1["Tier 1 边缘轻量 LLM<br/>functions/api/nlu.js (Workers AI)"]
    T1 -->|成功| FW
    T1 -->|超时或失败| GUARD

    API_CHK -->|否 - 纯静态默认| GUARD{"确定性守卫：<br/>已命中明确型号/品牌/<br/>日期/排除/澄清？"}
    GUARD -->|是 - 精确查询防污染| FW["L3 统一 Intent JSON 防火墙<br/>src/schema.js · sanitizePlan()<br/>品牌渠道归一化 · 排除项优先剔除"]
    GUARD -->|否 - 开放式口语| T2A["Tier 2A Chrome 内置 AI<br/>Gemini Nano (0 下载)"]

    T2A -->|成功| FW
    T2A -->|不可用| T2B["Tier 2B 浏览器语义路由<br/>Transformers.js (e5-small)<br/>受 2500ms 超时预算保护"]
    T2B -->|命中意图| FW
    T2B -->|超时或低置信度| FW

    FW --> CLR_CHK{"存在模糊简称<br/>unclear（如 500 / ５００）？"}
    CLR_CHK -->|是| CLR["L5 clarify 澄清分支<br/>弹出候选按钮 → replaceUnclearToken()<br/>NFKC 安全替换后重查"]
    CLR --> T3

    CLR_CHK -->|否| LAZY["L4 按需分片数据层<br/>src/lazy-loader.js · getTable()<br/>首次查询才拉取 /data/*.json 并缓存"]
    LAZY --> OUT["L5 确定性结果输出<br/>catalog / content / competitor<br/>零幻觉 · 带原文引用"]

    OUT -.->|仅用户点击下载时触发| OFF["按需离线打包<br/>buildOfflineHtml()<br/>前端实时拼装单文件 HTML 导出"]
```

---

### 3. 规则 + 本地语义模型混合路由设计

很多项目把“规则”和“AI 模型”做成二选一，但实战中最稳的方案是 **Tier 3 先行 + Tier 2 选择性补强 + Schema 防火墙收口**：

- **确定性守卫（Authoritative Guard）**：永远先在 `0ms` 内跑完 Tier 3。一旦明确命中了产品型号、品牌、日期范围、否定条件或歧义型号（如 `no video NX500P`、`2026年2月视频`、`ApexSound Aero E-420`），直接返回，绝不让模糊语义打分把精确查询污染成跨模块大报告。
- **选择性语义补强 + 严格耗时预算**：只有遇到开放式口语表达（没有命中明确实体与结构化条件）时，才触发 Tier 2A（Chrome 内置 AI）或 Tier 2B（`Xenova/multilingual-e5-small` 中英跨语言余弦相似度）。通过 `Promise.race` 限制超时上限（默认 `2500ms`），即使首次下载模型慢或断网，也能毫秒级回退到 Tier 3，绝不卡住界面。
- **实战中踩过并彻底修补的 NLU 细节**：
  - **中文日期优先解析**：在 CJK/ASCII 插空格之前解析 `2026年2月`、`近 7 天`、`上周`、`last 14 days`，防止退化为查全年。
  - **短语级否定拆分**：`no video NX500P` 只把 `video` 放进 `exclude`，绝不贪婪吞噬后面的型号 `NX500P`；`not peakline prices` 正确排除 `PeakLine` 同时保留 `price: true`。
  - **竞品 SKU 隔离**：先剥离已知竞品 SKU 规则（如 `Aero E-420`），再匹配本品型号（如 `LX420`），避免竞品查询误撞本品或误报未知型号。
  - **年份与价格守卫**：`YouTube 2026 under 500` 不会把年份 `2026` 或价格 `500` 误判成模糊型号。
  - **全角安全澄清替换**：输入全角 `５００` 触发候选确认（`NX500P` / `NX500`），点击候选时通过 NFKC 安全边界替换，彻底杜绝澄清死循环。

---

### 4. 离线 HTML 按需打包方案

对于既想在线秒开、又想保留“一键下载离线单文件 HTML 发给同事”的工作台，[`src/lazy-loader.js`](./src/lazy-loader.js) 提供了按需打包模式：

1. 日常在线访问只加载极简壳子与按需 JSON 分片；
2. 仅在用户主动点击「下载离线版」时，前端再拉取离线壳模板与最新 JSON 数据，经 `buildOfflineHtml()`（自动将 `<` 转义为 `\u003c` 防止闭合 `</script>` 注入）在浏览器端实时拼装成单文件 Blob 触发下载。

---

## 目录结构

```text
ember-nlu-kit/
├── README.md                  # 英文文档
├── README.zh-CN.md            # 中文文档（当前文件）
├── config.js                  # 三层引擎启停与超时配置
├── _headers                   # 静态资源版本化缓存头参考（Cloudflare Pages / Netlify）
├── src/
│   ├── ember-nlu.js           # 对外统一入口（Tier 1 -> 2A -> 2B -> 3 级联调度）
│   ├── fallback-rules.js      # Tier 3 确定性双语本地引擎（0ms、零依赖）
│   ├── semantic-router.js     # Tier 2A Chrome 内置 AI + Tier 2B Transformers.js 语义路由
│   ├── schema.js              # Intent JSON 防火墙、实体归一化、全角安全替换
│   └── lazy-loader.js         # 竞态安全的按需 JSON 加载器 + 按需离线 HTML 打包器
├── examples/
│   └── demo-domain.js         # 100% 虚构的 NovaGear 示例业务域配置
├── functions/
│   └── api/nlu.js             # 可选 Tier 1 Cloudflare Pages Function（Workers AI 模板）
├── demo/
│   └── index.html             # 零构建可交互 NLU 试验台
├── docs/
│   └── architecture.html      # 零依赖五层交互式架构可视化页（支持中英切换）
└── tests/
    └── run-tests.mjs          # 14 项核心回归测试用例
```

---

## 快速上手

### 1. 本地打开交互式 Demo 与架构图

无需打包、无需安装任何 `npm` 依赖，用任意静态服务器启动即可：

```bash
python3 -m http.server 8080
```

浏览器访问：
- **在线 NLU 交互试验台**：`http://localhost:8080/demo/`
- **五层交互式架构可视化页**：`http://localhost:8080/docs/architecture.html`

### 2. 运行回归测试

```bash
node tests/run-tests.mjs
```

### 3. 接入你自己的业务域

只需按 [`examples/demo-domain.js`](./examples/demo-domain.js) 的格式替换产品列表、品牌别名、竞品 SKU 规则和语义原型即可复用整套引擎：

```js
import { createEmberNLU } from "./src/ember-nlu.js";
import { DEMO_DOMAIN } from "./examples/demo-domain.js";

const nlu = createEmberNLU({
  domain: DEMO_DOMAIN, // 替换为你的自定义业务域配置
  config: {
    apiEndpoint: "",           // 填 "/api/nlu" 即可无缝开启 Tier 1 Cloudflare Workers AI
    enableChromeBuiltInAI: true,
    enableBrowserSemantic: true,
    apiTimeoutMs: 2500
  }
});

// 同步 0ms 解析（Tier 3）
const fastPlan = nlu.parseSync("no video NX500P");

// 异步渐进式解析（Tier 1 -> 2A -> 2B -> 3）
const smartPlan = await nlu.parse("/brief NX500P camping");
```

### 4. 可选：升级到 Tier 1（Cloudflare Pages + Workers AI）

如果希望手机端零模型下载同时享受免费边缘轻量大模型：
1. 将站点部署到 **Cloudflare Pages**（保留 [`functions/api/nlu.js`](./functions/api/nlu.js)）；
2. 在 Cloudflare Pages 设置中绑定名为 `AI` 的 Workers AI Binding，并把线上域名加入 `ALLOWED_ORIGINS`；
3. 将 [`config.js`](./config.js) 中的 `apiEndpoint` 改为 `"/api/nlu"`，前端业务代码一行不用改。

---

## 开源依赖与参考致谢

本仓库的核心模块（`src/fallback-rules.js`、`src/schema.js`、`src/ember-nlu.js`、`src/lazy-loader.js`）均为面向双语纯静态工作台自主编写并实战调优（包括 0ms 确定性守卫、`2500ms` 超时熔断、短语级否定拆分、竞品 SKU 隔离与按需离线打包）。

实际接入或思路参考的 GitHub 开源项目：

- **可选浏览器推理运行时 / 标准接口**
  - [huggingface/transformers.js](https://github.com/huggingface/transformers.js)（Apache-2.0）—— Tier 2B 按需动态加载的浏览器端 ONNX 语义推理运行时。
  - [webmachinelearning/prompt-api](https://github.com/webmachinelearning/prompt-api) —— Tier 2A 探测的浏览器内置 AI（`window.LanguageModel`）标准接口提案。
- **架构思路参考**
  - [aurelio-labs/semantic-router](https://github.com/aurelio-labs/semantic-router)（MIT）—— 参考了“用向量相似度做高速意图路由、而非让大模型自由生成”的设计思路。

## 脱敏说明

本仓库中的所有产品型号（`NX500P`、`LX420` 等）、品牌名称（`NovaGear`、`PeakLine`、`ApexSound` 等）与示例数据均为 **100% 虚构**，仅用于演示框架结构与自动化测试，不包含任何真实商业数据。

## 开源协议

[MIT](./LICENSE)

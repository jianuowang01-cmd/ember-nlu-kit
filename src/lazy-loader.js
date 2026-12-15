/**
 * src/lazy-loader.js — Static Chunked Data Loader & On-Demand Offline Packager
 *
 * Production pattern for migrating a bloated single-file HTML studio (~14 MB)
 * to a fast static chunked web app (<200 KB initial HTML) while still preserving
 * a one-click portable offline HTML download feature.
 */

/**
 * Creates a cached, race-condition-safe JSON table loader for static sites.
 *
 * @param {Record<string, string>} dataPaths Map of dataset key -> versioned static JSON URL
 *   e.g. { catalog: "./data/catalog.json?v=abc123", content: "./data/content.json?v=def456" }
 */
export function createLazyTableStore(dataPaths = {}) {
  const rawTables = new Map();
  let viewRequestSeq = 0;

  /**
   * Fetch and cache a dataset once on demand. Failed reads evict themselves so retries work.
   */
  function getTable(name) {
    if (!rawTables.has(name)) {
      const path = dataPaths[name];
      if (!path) {
        return Promise.reject(new Error(`Unknown dataset: ${name}`));
      }
      const pending = fetch(path, { mode: "same-origin", cache: "no-cache" })
        .then(async (res) => {
          if (!res.ok) throw new Error(`Failed to fetch ${name} (${res.status})`);
          const rows = await res.json();
          if (!Array.isArray(rows)) throw new Error(`Dataset ${name} must be a JSON array`);
          return rows;
        })
        .catch((err) => {
          rawTables.delete(name);
          throw err;
        });
      rawTables.set(name, pending);
    }
    return rawTables.get(name);
  }

  /**
   * Guards async tab switches against stale responses when the user clicks rapidly.
   */
  function loadView(loaderPromise, onReady, onError) {
    const seq = ++viewRequestSeq;
    return loaderPromise
      .then((result) => {
        if (seq === viewRequestSeq) onReady(result);
      })
      .catch((err) => {
        if (seq === viewRequestSeq && typeof onError === "function") onError(err);
      });
  }

  function clearCache(name) {
    if (name) rawTables.delete(name);
    else rawTables.clear();
  }

  return { getTable, loadView, clearCache };
}

/**
 * On-demand offline HTML bundler pattern.
 * Instead of embedding megabytes of JSON inside index.html on every page load,
 * assemble the standalone offline HTML file ONLY when the user clicks "Download Offline Copy".
 *
 * @param {Object} params
 * @param {string} params.shellTemplate HTML shell containing a placeholder token
 * @param {Record<string, unknown>} params.datasets Datasets fetched on demand
 * @param {string} [params.placeholder] Marker token inside shellTemplate
 * @returns {string} Self-contained offline HTML string
 */
export function buildOfflineHtml({
  shellTemplate,
  datasets,
  placeholder = "<!--__INLINE_DATASETS__-->"
}) {
  const safeJson = JSON.stringify(datasets).replace(/</g, "\\u003c");
  const scriptBlock = `<script id="offline-datasets" type="application/json">${safeJson}</script>`;
  if (!shellTemplate.includes(placeholder)) {
    throw new Error(`Placeholder ${placeholder} not found in shellTemplate`);
  }
  return shellTemplate.replace(placeholder, () => scriptBlock);
}

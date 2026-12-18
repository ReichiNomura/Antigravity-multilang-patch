/**
 * Antigravity Desktop App - Non-intrusive Hybrid Localization Engine
 * Injected via CDP (Chrome DevTools Protocol).
 *
 * Strategy:
 *  1. Intercepts /i18n/en.json fetch on document load and serves Antigravity's
 *     built-in /i18n/ja.json merged with dict/i18n-overrides.json (~6,957 entries).
 *  2. Also loads /i18n/en.json + /i18n/ja.json + overrides into the DOM exact map
 *     for immediate hot-injection into already-running windows and hardcoded strings.
 *  3. Translates DOM text nodes & placeholder/title/aria-label attributes with
 *     MutationObserver while safely skipping code blocks, editors, and terminals.
 *
 * Toggle translated / English at any time with: Alt + Shift + J
 * Cycle languages (ja -> zh-CN -> zh-TW -> ko) with: Alt + Shift + L
 */
(function initAntigravityJaPatch(dictPayload, overridesPayload, langPayload) {
  'use strict';

  const GLOBAL_KEY = '__ANTIGRAVITY_JA_PATCH__';
  const STORAGE_KEY = 'antigravity_ja_patch_enabled';

  const PATCH_VERSION = '2.3.0';

  // If already initialized with current version, hot-update dictionaries and re-apply
  if (
    window[GLOBAL_KEY] &&
    window[GLOBAL_KEY].version === PATCH_VERSION &&
    typeof window[GLOBAL_KEY].updateDictionary === 'function'
  ) {
    window[GLOBAL_KEY].updateDictionary(dictPayload, overridesPayload, langPayload);
    return;
  }

  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEXTAREA',
    'CODE',
    'PRE',
    'SVG',
    'MATH',
    'CANVAS',
    'IFRAME',
  ]);

  const SKIP_SELECTORS = [
    '.monaco-editor',
    '.xterm',
    '.cm-editor',
    '[contenteditable="true"]',
    '[contenteditable="plaintext-only"]',
    '[data-ag-ja-skip="true"]',
    // Swarm sidecar dynamic user/agent content (keep board chrome translated)
    '.msg-body',
    '#swarm-title',
    '[data-testid="swarm-raw"]',
  ].join(',');

  const TRANSLATABLE_ATTRS = ['placeholder', 'title', 'aria-label'];
  const MAX_TEXT_LENGTH = 600;

  let baseExactMap = new Map();
  let catalogExactMap = new Map();
  let exactMap = new Map();
  let prefixPatternBuckets = new Map();
  let wildcardPatterns = [];
  let totalPatternCount = 0;
  let i18nOverrides = {};
  let catalogLoaded = false;
  let enabled = true;
  let activeLang = (langPayload && typeof langPayload.lang === 'string') ? langPayload.lang : 'ja';
  let activeLangLabel = (langPayload && typeof langPayload.label === 'string') ? langPayload.label : activeLang;
  let catalogCandidates = (langPayload && Array.isArray(langPayload.catalogCandidates) && langPayload.catalogCandidates.length > 0)
    ? langPayload.catalogCandidates
    : [activeLang];

  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'false') enabled = false;
  } catch {
    // localStorage may be restricted in some contexts
  }

  const originalTextMap = new WeakMap(); // Text -> string
  const originalAttrMap = new WeakMap(); // Element -> Record<string, string>
  const pendingRoots = new Set();
  let rafScheduled = false;

  const origFetch = typeof window.fetch === 'function' ? window.fetch.bind(window) : null;

  function rebuildExactMap() {
    // Base dict/ja.json takes precedence over auto-extracted catalog pairs so user edits always win
    exactMap = new Map(catalogExactMap);
    for (const [en, ja] of baseExactMap.entries()) {
      exactMap.set(en, ja);
    }
  }

  function loadDictionary(payload, overrides) {
    baseExactMap = new Map();
    prefixPatternBuckets = new Map();
    wildcardPatterns = [];
    totalPatternCount = 0;
    i18nOverrides = overrides && typeof overrides === 'object' ? overrides : {};

    if (payload && typeof payload === 'object') {
      if (payload.exact && typeof payload.exact === 'object') {
        for (const [en, ja] of Object.entries(payload.exact)) {
          if (typeof en === 'string' && typeof ja === 'string') {
            baseExactMap.set(en, ja);
          }
        }
      }

      if (Array.isArray(payload.patterns)) {
        for (const item of payload.patterns) {
          if (!item || typeof item.regex !== 'string' || typeof item.replace !== 'string') continue;
          try {
            const compiled = {
              re: new RegExp(item.regex, item.flags || ''),
              replace: item.replace,
            };
            totalPatternCount++;
            if (typeof item.prefix === 'string' && item.prefix.length === 4 && !item.flags) {
              let bucket = prefixPatternBuckets.get(item.prefix);
              if (!bucket) {
                bucket = [];
                prefixPatternBuckets.set(item.prefix, bucket);
              }
              bucket.push(compiled);
            } else {
              wildcardPatterns.push(compiled);
            }
          } catch {
            // Ignore malformed regex entry
          }
        }
      }
    }

    rebuildExactMap();
  }

  function mergeCatalogs(enCatalog, jaCatalog) {
    const merged = {};
    const keys = new Set([
      ...Object.keys(enCatalog || {}),
      ...Object.keys(jaCatalog || {}),
    ]);

    for (const key of keys) {
      const enEntry = enCatalog?.[key];
      const jaEntry = jaCatalog?.[key];
      const enMsg = enEntry?.message;
      const jaMsg = jaEntry?.message;

      if (jaEntry && jaMsg && jaMsg !== enMsg) {
        merged[key] = jaEntry;
      } else if (enMsg && Object.prototype.hasOwnProperty.call(i18nOverrides, enMsg)) {
        merged[key] = {
          ...(jaEntry || enEntry),
          message: i18nOverrides[enMsg],
        };
      } else if (jaEntry) {
        merged[key] = jaEntry;
      } else if (enEntry) {
        merged[key] = enEntry;
      }
    }

    return merged;
  }

  function populateCatalogExactMap(enCatalog, mergedCatalog) {
    const nextMap = new Map();
    if (!enCatalog || !mergedCatalog) return;

    for (const [key, enEntry] of Object.entries(enCatalog)) {
      const enMsg = enEntry?.message;
      const jaMsg = mergedCatalog[key]?.message;
      if (!enMsg || !jaMsg || enMsg === jaMsg) continue;
      // Skip parameterized/ICU messages for exact DOM matching
      if (enEntry.placeholders && Object.keys(enEntry.placeholders).length > 0) continue;
      if (/\$[A-Z0-9_]+\$/.test(enMsg) || /\{[A-Za-z0-9_]+,\s*(plural|select)/.test(enMsg)) continue;
      const trimmedEn = enMsg.trim();
      const trimmedJa = jaMsg.trim();
      if (trimmedEn && trimmedJa && trimmedEn !== trimmedJa && !nextMap.has(trimmedEn)) {
        nextMap.set(trimmedEn, trimmedJa);
      }
    }

    catalogExactMap = nextMap;
    catalogLoaded = true;
    rebuildExactMap();
  }

  function isEnCatalogUrl(urlStr) {
    if (typeof urlStr !== 'string') return false;
    try {
      const u = new URL(urlStr, window.location.href);
      return /\/i18n\/en\.json$/i.test(u.pathname);
    } catch {
      return false;
    }
  }

  function toLocaleCatalogUrls(urlStr) {
    const urls = [];
    for (const code of catalogCandidates) {
      try {
        const u = new URL(urlStr, window.location.href);
        u.pathname = u.pathname.replace(/\/i18n\/en\.json$/i, `/i18n/${code}.json`);
        urls.push(u.toString());
      } catch {
        // Ignore invalid candidate
      }
    }
    return urls;
  }

  async function fetchFirstAvailableCatalog(urlList) {
    for (const url of urlList) {
      try {
        const resp = await origFetch(url, { credentials: 'same-origin' });
        const ct = resp?.headers?.get('content-type') || '';
        if (resp && resp.ok && ct.includes('json')) {
          return resp;
        }
      } catch {
        // Try next candidate
      }
    }
    return null;
  }

  // Hook window.fetch before Antigravity's main.js loads /i18n/en.json
  if (origFetch) {
    window.fetch = async function patchedFetch(input, init) {
      const urlStr = typeof input === 'string' ? input : input?.url;
      if (enabled && isEnCatalogUrl(urlStr)) {
        try {
          const [enResp, locResp] = await Promise.all([
            origFetch(input, init),
            fetchFirstAvailableCatalog(toLocaleCatalogUrls(urlStr)).catch(() => null),
          ]);

          const enCT = enResp?.headers?.get('content-type') || '';
          const locCT = locResp?.headers?.get('content-type') || '';
          if (enResp && enResp.ok && locResp && locResp.ok && enCT.includes('json') && locCT.includes('json')) {
            const [enCatalog, locCatalog] = await Promise.all([
              enResp.clone().json(),
              locResp.json(),
            ]);
            const merged = mergeCatalogs(enCatalog, locCatalog);
            populateCatalogExactMap(enCatalog, merged);
            return new Response(JSON.stringify(merged), {
              status: 200,
              statusText: 'OK',
              headers: { 'Content-Type': 'application/json; charset=utf-8' },
            });
          }
          return enResp;
        } catch {
          return origFetch(input, init);
        }
      }
      return origFetch(input, init);
    };
  }

  // For already-loaded windows (hot-injection), fetch built-in catalogs in background
  async function syncBuiltInCatalogs() {
    if (!origFetch) return;
    if (!/^https?:$/i.test(window.location.protocol)) return;
    try {
      const baseOrigin = window.location.origin;
      const locUrls = catalogCandidates.map((code) => `${baseOrigin}/i18n/${code}.json`);
      const [enResp, locResp] = await Promise.all([
        origFetch(`${baseOrigin}/i18n/en.json`, { credentials: 'same-origin' }),
        fetchFirstAvailableCatalog(locUrls),
      ]);
      const enCT = enResp?.headers?.get('content-type') || '';
      const locCT = locResp?.headers?.get('content-type') || '';
      if (!enResp.ok || !locResp || !locResp.ok || !enCT.includes('json') || !locCT.includes('json')) return;
      const [enCatalog, locCatalog] = await Promise.all([enResp.json(), locResp.json()]);
      const merged = mergeCatalogs(enCatalog, locCatalog);
      populateCatalogExactMap(enCatalog, merged);
      if (enabled && document.body) {
        walkAndTranslate(document.body);
      }
    } catch {
      // Ignore on pages without /i18n/ endpoint
    }
  }

  function translateString(raw) {
    if (!raw || typeof raw !== 'string') return null;

    const trimmed = raw.trim();
    if (!trimmed || trimmed.length > MAX_TEXT_LENGTH) return null;
    // Fast-path: skip strings without any ASCII letters (already Japanese, numbers, symbols)
    if (!/[A-Za-z]/.test(trimmed)) return null;

    let translated = exactMap.get(trimmed);
    if (translated === undefined) {
      if (trimmed.length >= 4) {
        const bucket = prefixPatternBuckets.get(trimmed.slice(0, 4));
        if (bucket) {
          for (let i = 0; i < bucket.length; i++) {
            const { re, replace } = bucket[i];
            if (re.test(trimmed)) {
              translated = trimmed.replace(re, replace);
              break;
            }
          }
        }
      }
      if (translated === undefined) {
        for (let i = 0; i < wildcardPatterns.length; i++) {
          const { re, replace } = wildcardPatterns[i];
          if (re.test(trimmed)) {
            translated = trimmed.replace(re, replace);
            break;
          }
        }
      }
    }

    if (translated === undefined || translated === trimmed) return null;

    const leading = raw.match(/^\s*/)[0];
    const trailing = raw.match(/\s*$/)[0];
    return leading + translated + trailing;
  }

  function shouldSkipElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (typeof el.closest === 'function' && el.closest(SKIP_SELECTORS)) return true;
    return false;
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== Node.TEXT_NODE) return;
    const parent = node.parentElement;
    if (!parent || shouldSkipElement(parent)) return;

    if (!enabled) {
      if (originalTextMap.has(node)) {
        const orig = originalTextMap.get(node);
        if (node.nodeValue !== orig) node.nodeValue = orig;
      }
      return;
    }

    const current = node.nodeValue;
    if (!current || !current.trim()) return;

    const prevOrig = originalTextMap.get(node);
    const sourceText =
      prevOrig !== undefined && translateString(prevOrig) === current ? prevOrig : current;

    const next = translateString(sourceText);
    if (next !== null && next !== current) {
      originalTextMap.set(node, sourceText);
      node.nodeValue = next;
    }
  }

  function processElementAttrs(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE || shouldSkipElement(el)) return;

    let origMap = originalAttrMap.get(el);

    for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
      const attr = TRANSLATABLE_ATTRS[i];
      if (!el.hasAttribute(attr)) continue;

      const current = el.getAttribute(attr);
      if (!enabled) {
        if (origMap && Object.prototype.hasOwnProperty.call(origMap, attr)) {
          if (current !== origMap[attr]) el.setAttribute(attr, origMap[attr]);
        }
        continue;
      }

      const prevOrig = origMap ? origMap[attr] : undefined;
      const sourceText =
        prevOrig !== undefined && translateString(prevOrig) === current ? prevOrig : current;

      const next = translateString(sourceText);
      if (next !== null && next !== current) {
        if (!origMap) {
          origMap = {};
          originalAttrMap.set(el, origMap);
        }
        origMap[attr] = sourceText;
        el.setAttribute(attr, next);
      }
    }
  }

  function walkAndTranslate(root) {
    if (!root) return;

    if (root.nodeType === Node.TEXT_NODE) {
      processTextNode(root);
      return;
    }

    if (root.nodeType === Node.ELEMENT_NODE) {
      if (shouldSkipElement(root)) return;
      processElementAttrs(root);
      if (root.shadowRoot) {
        walkAndTranslate(root.shadowRoot);
      }
    }

    const walker = document.createTreeWalker(
      root,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      {
        acceptNode(node) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            if (shouldSkipElement(node)) return NodeFilter.FILTER_REJECT;
            return NodeFilter.FILTER_ACCEPT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      }
    );

    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) {
        processTextNode(current);
      } else if (current.nodeType === Node.ELEMENT_NODE) {
        processElementAttrs(current);
        if (current.shadowRoot) {
          walkAndTranslate(current.shadowRoot);
        }
      }
      current = walker.nextNode();
    }
  }

  function scheduleFlush(node) {
    if (node) pendingRoots.add(node);
    if (rafScheduled) return;
    rafScheduled = true;
    requestAnimationFrame(() => {
      rafScheduled = false;
      const roots = Array.from(pendingRoots);
      pendingRoots.clear();
      for (let i = 0; i < roots.length; i++) {
        if (roots[i] && roots[i].isConnected !== false) {
          walkAndTranslate(roots[i]);
        }
      }
    });
  }

  function showToast(message) {
    try {
      const id = 'ag-ja-patch-toast';
      let el = document.getElementById(id);
      if (!el) {
        el = document.createElement('div');
        el.id = id;
        el.setAttribute('data-ag-ja-skip', 'true');
        Object.assign(el.style, {
          position: 'fixed',
          right: '16px',
          bottom: '16px',
          zIndex: '2147483647',
          padding: '8px 14px',
          borderRadius: '8px',
          background: 'rgba(24, 24, 27, 0.92)',
          color: '#f4f4f5',
          fontSize: '12px',
          fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
          boxShadow: '0 4px 14px rgba(0,0,0,0.35)',
          border: '1px solid rgba(255,255,255,0.12)',
          pointerEvents: 'none',
          transition: 'opacity 0.2s ease',
        });
        document.body.appendChild(el);
      }
      el.textContent = message;
      el.style.opacity = '1';
      clearTimeout(el._timer);
      el._timer = setTimeout(() => {
        el.style.opacity = '0';
      }, 2200);
    } catch {
      // Ignore toast errors
    }
  }

  function setEnabled(nextEnabled, silent) {
    enabled = Boolean(nextEnabled);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(enabled));
    } catch {
      // Ignore storage errors
    }
    if (document.body) {
      walkAndTranslate(document.body);
    }
    if (!silent) {
      showToast(
        enabled
          ? `Antigravity UI: ${activeLangLabel} (Alt+Shift+J: EN / Alt+Shift+L: Lang)`
          : 'Antigravity UI: English (Alt+Shift+J: Restore / Alt+Shift+L: Lang)'
      );
    }
  }

  function collectUntranslated() {
    const found = new Set();
    if (!document.body) return [];

    const consider = (raw) => {
      const text = (raw || '').trim();
      if (
        text.length >= 2 &&
        text.length <= 240 &&
        /[A-Za-z]/.test(text) &&
        !/[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(text) &&
        !exactMap.has(text) &&
        translateString(text) === null
      ) {
        found.add(text);
      }
    };

    const walker = document.createTreeWalker(
      document.body,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
    );
    let node = walker.nextNode();
    while (node) {
      if (node.nodeType === Node.TEXT_NODE) {
        const parent = node.parentElement;
        if (parent && !shouldSkipElement(parent)) {
          consider(node.nodeValue);
        }
      } else if (node.nodeType === Node.ELEMENT_NODE && !shouldSkipElement(node)) {
        for (let i = 0; i < TRANSLATABLE_ATTRS.length; i++) {
          const val = node.getAttribute(TRANSLATABLE_ATTRS[i]);
          if (val) consider(val);
        }
      }
      node = walker.nextNode();
    }
    return Array.from(found).sort();
  }

  const observer = new MutationObserver((mutations) => {
    if (!enabled) return;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === 'characterData') {
        scheduleFlush(m.target);
      } else if (m.type === 'attributes') {
        scheduleFlush(m.target);
      } else if (m.type === 'childList') {
        for (let j = 0; j < m.addedNodes.length; j++) {
          scheduleFlush(m.addedNodes[j]);
        }
      }
    }
  });

  function startObserver() {
    const target = document.documentElement || document.body;
    if (!target) return;
    observer.observe(target, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS,
    });
    walkAndTranslate(target);
    if (!catalogLoaded) {
      syncBuiltInCatalogs();
    }
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || !e.shiftKey) return;
      if (e.key === 'J' || e.key === 'j' || e.code === 'KeyJ') {
        e.preventDefault();
        setEnabled(!enabled, false);
      } else if (e.key === 'L' || e.key === 'l' || e.code === 'KeyL') {
        e.preventDefault();
        if (!enabled) {
          setEnabled(true, true);
        }
        if (typeof window.__antigravitySetLang === 'function') {
          window.__antigravitySetLang('cycle');
        } else {
          showToast('Language cycle requires daemon connection (launch-ja.bat)');
        }
      }
    },
    true
  );

  loadDictionary(dictPayload, overridesPayload);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', startObserver, { once: true });
  } else {
    startObserver();
  }

  window[GLOBAL_KEY] = {
    version: PATCH_VERSION,
    isEnabled: () => enabled,
    setEnabled,
    toggle: () => setEnabled(!enabled, false),
    getStats: () => ({
      version: PATCH_VERSION,
      lang: activeLang,
      enabled,
      catalogLoaded,
      catalogExactCount: catalogExactMap.size,
      baseExactCount: baseExactMap.size,
      totalExactCount: exactMap.size,
      overrideCount: Object.keys(i18nOverrides).length,
      patternCount: totalPatternCount,
      prefixBucketCount: prefixPatternBuckets.size,
      wildcardPatternCount: wildcardPatterns.length,
    }),
    updateDictionary(nextPayload, nextOverrides, nextLangPayload) {
      let langChanged = false;
      if (nextLangPayload && typeof nextLangPayload.lang === 'string' && nextLangPayload.lang !== activeLang) {
        activeLang = nextLangPayload.lang;
        activeLangLabel = typeof nextLangPayload.label === 'string' ? nextLangPayload.label : activeLang;
        catalogCandidates = (Array.isArray(nextLangPayload.catalogCandidates) && nextLangPayload.catalogCandidates.length > 0)
          ? nextLangPayload.catalogCandidates
          : [activeLang];
        catalogExactMap = new Map();
        catalogLoaded = false;
        langChanged = true;
      }
      loadDictionary(nextPayload, nextOverrides);
      if (langChanged && document.body) {
        restoreOriginal(document.body);
      }
      syncBuiltInCatalogs();
      if (enabled && document.body) walkAndTranslate(document.body);
      if (langChanged) {
        enabled = true;
        try {
          window.localStorage.setItem(STORAGE_KEY, 'true');
        } catch {
          // Ignore storage errors
        }
        showToast(`Antigravity UI: ${activeLangLabel} (${activeLang}) — saved as default`);
      }
    },
    collectUntranslated,
  };
})(__ANTIGRAVITY_JA_DICT__, __ANTIGRAVITY_JA_OVERRIDES__, __ANTIGRAVITY_JA_LANG__);

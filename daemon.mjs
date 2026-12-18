#!/usr/bin/env node
/**
 * Antigravity Desktop App - Non-intrusive CDP Localization Daemon
 * Requirements: Node.js 22+ (built-in fetch & WebSocket, zero npm dependencies)
 *
 * Usage:
 *   node daemon.mjs [--port 9222] [--lang ja|zh-CN|zh-TW|ko] [--collect] [--once]
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const INJECT_PATH = path.join(__dirname, 'inject.js');
const DICT_DIR = path.join(__dirname, 'dict');
const CONFIG_PATH = path.join(__dirname, 'config.json');

const SUPPORTED_LANGS = {
  ja: {
    label: '日本語',
    catalogCandidates: ['ja'],
  },
  'zh-CN': {
    label: '简体中文',
    catalogCandidates: ['zh-CN', 'zh-cn', 'zh-Hans', 'zh'],
  },
  'zh-TW': {
    label: '繁體中文',
    catalogCandidates: ['zh-TW', 'zh-tw', 'zh-Hant'],
  },
  ko: {
    label: '한국어',
    catalogCandidates: ['ko', 'ko-KR', 'ko-kr'],
  },
};
const LANG_ORDER = Object.keys(SUPPORTED_LANGS);
const LANG_BINDING_NAME = '__antigravitySetLang';

const args = process.argv.slice(2);
function getArgValue(flag, fallback) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  return fallback;
}

function readConfigLang() {
  try {
    if (!fs.existsSync(CONFIG_PATH)) return null;
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/^\uFEFF/, '');
    const cfg = JSON.parse(raw);
    if (cfg && typeof cfg.lang === 'string' && SUPPORTED_LANGS[cfg.lang]) {
      return cfg.lang;
    }
  } catch {
    // Ignore malformed config.json
  }
  return null;
}

function saveConfigLang(lang) {
  try {
    const json = JSON.stringify({ lang }, null, 2) + '\n';
    fs.writeFileSync(CONFIG_PATH, json, 'utf8');
  } catch (err) {
    log(`config.json 保存エラー: ${err.message}`);
  }
}

const PORT = Number(getArgValue('--port', '9222'));
const CLI_LANG = getArgValue('--lang', '');
let LANG = (CLI_LANG && SUPPORTED_LANGS[CLI_LANG]) ? CLI_LANG : (readConfigLang() || 'ja');
const MODE_COLLECT = args.includes('--collect');
const MODE_ONCE = args.includes('--once');
const POLL_INTERVAL_MS = 1500;
const STARTUP_TIMEOUT_MS = 60000;
const DISCONNECT_EXIT_COUNT = 6; // ~9 seconds after Antigravity closes

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error(`[ag-ja] Invalid port: ${PORT}`);
  process.exit(1);
}

if (typeof globalThis.WebSocket !== 'function' || typeof globalThis.fetch !== 'function') {
  console.error('[ag-ja] Node.js 22+ with built-in fetch and WebSocket is required.');
  process.exit(1);
}

function log(msg) {
  const ts = new Date().toLocaleTimeString('ja-JP', { hour12: false });
  console.log(`[${ts}] [ag-ja] ${msg}`);
}

function getDictPaths(lang) {
  const isJa = lang === 'ja';
  return {
    dictPath: path.join(DICT_DIR, `${lang}.json`),
    swarmDictPath: path.join(DICT_DIR, `swarm-${lang}.json`),
    catalogPath: path.join(DICT_DIR, `catalog-${lang}.json`),
    catalogPatternsPath: path.join(DICT_DIR, isJa ? 'catalog-patterns.json' : `catalog-patterns-${lang}.json`),
    overridesPath: path.join(DICT_DIR, isJa ? 'i18n-overrides.json' : `i18n-overrides-${lang}.json`),
  };
}

function buildInjectSource() {
  const template = fs.readFileSync(INJECT_PATH, 'utf8');
  const paths = getDictPaths(LANG);
  const dictRaw = fs.readFileSync(paths.dictPath, 'utf8');
  // Validate JSON before injecting
  const dictObj = JSON.parse(dictRaw);

  // Merge optional bundled catalog-<lang>.json and plugin dictionaries (e.g. swarm-<lang>.json)
  let mergedExact = {};
  if (fs.existsSync(paths.catalogPath)) {
    const catalogObj = JSON.parse(fs.readFileSync(paths.catalogPath, 'utf8'));
    if (catalogObj && typeof catalogObj === 'object') {
      mergedExact = { ...catalogObj };
    }
  }
  const combinedPatterns = Array.isArray(dictObj.patterns) ? [...dictObj.patterns] : [];
  if (fs.existsSync(paths.swarmDictPath)) {
    const swarmObj = JSON.parse(fs.readFileSync(paths.swarmDictPath, 'utf8'));
    if (swarmObj?.exact && typeof swarmObj.exact === 'object') {
      Object.assign(mergedExact, swarmObj.exact);
    }
    if (Array.isArray(swarmObj?.patterns)) {
      combinedPatterns.push(...swarmObj.patterns);
    }
  }
  if (dictObj.exact && typeof dictObj.exact === 'object') {
    Object.assign(mergedExact, dictObj.exact);
  }
  if (fs.existsSync(paths.catalogPatternsPath)) {
    const catPatterns = JSON.parse(fs.readFileSync(paths.catalogPatternsPath, 'utf8'));
    if (Array.isArray(catPatterns)) {
      combinedPatterns.push(...catPatterns);
    }
  }

  const combinedDict = {
    ...dictObj,
    exact: mergedExact,
    patterns: combinedPatterns,
  };

  let overridesObj = {};
  if (fs.existsSync(paths.overridesPath)) {
    overridesObj = JSON.parse(fs.readFileSync(paths.overridesPath, 'utf8'));
  }

  const langInfo = SUPPORTED_LANGS[LANG] || SUPPORTED_LANGS.ja;
  const langPayload = {
    lang: LANG,
    label: langInfo.label,
    catalogCandidates: langInfo.catalogCandidates,
  };

  return template
    .replace('__ANTIGRAVITY_JA_DICT__', () => JSON.stringify(combinedDict))
    .replace('__ANTIGRAVITY_JA_OVERRIDES__', () => JSON.stringify(overridesObj))
    .replace('__ANTIGRAVITY_JA_LANG__', () => JSON.stringify(langPayload));
}

let currentScript = '';
try {
  currentScript = buildInjectSource();
} catch (err) {
  console.error(`[ag-l10n] Failed to load inject.js or dict/${LANG}.json:`, err.message);
  process.exit(1);
}

class CdpSession {
  constructor(target, onBindingCall) {
    this.id = target.id;
    this.title = target.title || target.url || target.id;
    this.wsUrl = target.webSocketDebuggerUrl;
    this.onBindingCall = onBindingCall;
    this.ws = null;
    this.msgId = 1;
    this.pending = new Map();
    this.closed = false;
    this.bindingRegistered = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;

      const timer = setTimeout(() => {
        ws.close();
        reject(new Error('WebSocket connect timeout'));
      }, 5000);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener('error', (ev) => {
        clearTimeout(timer);
        reject(new Error(ev?.message || 'WebSocket error'));
      });

      ws.addEventListener('message', (ev) => {
        try {
          const data = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
          if (data.id && this.pending.has(data.id)) {
            const { res, rej } = this.pending.get(data.id);
            this.pending.delete(data.id);
            if (data.error) rej(new Error(data.error.message || 'CDP error'));
            else res(data.result);
          } else if (
            data.method === 'Runtime.bindingCalled' &&
            data.params?.name === LANG_BINDING_NAME &&
            typeof this.onBindingCall === 'function'
          ) {
            this.onBindingCall(data.params.payload);
          }
        } catch {
          // Ignore malformed CDP message
        }
      });

      ws.addEventListener('close', () => {
        this.closed = true;
        for (const { rej } of this.pending.values()) {
          rej(new Error('WebSocket closed'));
        }
        this.pending.clear();
      });
    });
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('Session is not open'));
    }
    const id = this.msgId++;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async inject(scriptSource) {
    await this.send('Page.enable').catch(() => {});
    if (!this.bindingRegistered) {
      await this.send('Runtime.enable').catch(() => {});
      await this.send('Runtime.addBinding', { name: LANG_BINDING_NAME }).catch(() => {});
      this.bindingRegistered = true;
    }
    await this.send('Page.addScriptToEvaluateOnNewDocument', { source: scriptSource }).catch(() => {});
    await this.send('Runtime.evaluate', {
      expression: scriptSource,
      awaitPromise: false,
      returnByValue: false,
    });
  }

  async collectUntranslated() {
    const res = await this.send('Runtime.evaluate', {
      expression: 'window.__ANTIGRAVITY_JA_PATCH__ ? window.__ANTIGRAVITY_JA_PATCH__.collectUntranslated() : []',
      returnByValue: true,
    });
    return Array.isArray(res?.result?.value) ? res.result.value : [];
  }

  close() {
    this.closed = true;
    try {
      this.ws?.close();
    } catch {
      // Ignore
    }
  }
}

const sessions = new Map(); // target.id -> CdpSession
let everConnected = false;
let consecutiveFailures = 0;
const startedAt = Date.now();

function formatTargetLabel(target) {
  const raw = target.title || target.url || target.id || 'unknown';
  if (raw.startsWith('data:')) return 'data:text/html (overlay)';
  return raw.length > 80 ? raw.slice(0, 77) + '...' : raw;
}

function isTargetEligible(target) {
  if (!target || !target.webSocketDebuggerUrl) return false;
  const url = target.url || '';
  if (url.startsWith('devtools://') || url.startsWith('chrome-extension://')) return false;
  if (target.type === 'page' || target.type === 'webview') return true;
  // Allow Antigravity plugin:// and localhost sidecar UI iframes (e.g. Swarm board) without touching external iframes
  if (
    target.type === 'iframe' &&
    (url.startsWith('plugin://') || /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(url))
  ) {
    return true;
  }
  return false;
}

let switchingLang = false;

async function handleLanguageBinding(payload) {
  if (switchingLang) return;
  const requested = typeof payload === 'string' ? payload.trim() : '';
  let nextLang = '';
  if (requested === 'cycle') {
    const idx = LANG_ORDER.indexOf(LANG);
    nextLang = LANG_ORDER[(idx + 1) % LANG_ORDER.length];
  } else if (SUPPORTED_LANGS[requested]) {
    nextLang = requested;
  } else {
    return;
  }
  if (nextLang === LANG) return;

  switchingLang = true;
  const prevLang = LANG;
  try {
    LANG = nextLang;
    currentScript = buildInjectSource();
    saveConfigLang(LANG);
    log(`言語を切り替えました: ${prevLang} -> ${LANG} (${SUPPORTED_LANGS[LANG].label})`);
    for (const session of sessions.values()) {
      await session.inject(currentScript).catch(() => {});
    }
  } catch (err) {
    LANG = prevLang;
    log(`言語切替エラー (${nextLang}): ${err.message}`);
  } finally {
    switchingLang = false;
  }
}

async function fetchTargets() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2000);
  try {
    const resp = await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: controller.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function syncTargets() {
  let targets;
  try {
    targets = await fetchTargets();
    consecutiveFailures = 0;
    if (!everConnected) {
      everConnected = true;
      log(`CDP ポート ${PORT} に接続しました。`);
    }
  } catch {
    consecutiveFailures++;
    if (everConnected && consecutiveFailures >= DISCONNECT_EXIT_COUNT) {
      log('Antigravity の終了を検知したため、デーモンを終了します。');
      cleanupAndExit(0);
    }
    if (!everConnected && Date.now() - startedAt > STARTUP_TIMEOUT_MS) {
      log(`タイムアウト: ポート ${PORT} で Antigravity の CDP が見つかりませんでした。`);
      cleanupAndExit(1);
    }
    return;
  }

  const eligible = targets.filter(isTargetEligible);
  const activeIds = new Set(eligible.map((t) => t.id));

  // Cleanup closed targets
  for (const [id, session] of sessions.entries()) {
    if (!activeIds.has(id) || session.closed) {
      session.close();
      sessions.delete(id);
    }
  }

  // Attach to new targets
  for (const target of eligible) {
    if (sessions.has(target.id)) continue;
    const session = new CdpSession(target, handleLanguageBinding);
    try {
      await session.connect();
      await session.inject(currentScript);
      sessions.set(target.id, session);
      log(`翻訳 (${LANG}) を適用しました: ${formatTargetLabel(target)}`);
    } catch (err) {
      session.close();
      log(`ターゲット接続スキップ (${formatTargetLabel(target)}): ${err.message}`);
    }
  }

  if (MODE_COLLECT) {
    const allStrings = new Set();
    for (const session of sessions.values()) {
      try {
        const list = await session.collectUntranslated();
        list.forEach((s) => allStrings.add(s));
      } catch {
        // Ignore
      }
    }
    console.log('\n--- 未翻訳の英語 UI 文字列候補 ---');
    for (const s of Array.from(allStrings).sort()) {
      console.log(`  "${s}": "",`);
    }
    cleanupAndExit(0);
  }

  if (MODE_ONCE) {
    log('--once モードのため完了して終了します。');
    cleanupAndExit(0);
  }
}

let dictWatcher = null;
let reloadTimer = null;

function startDictWatcher() {
  if (MODE_ONCE || MODE_COLLECT) return;
  try {
    dictWatcher = fs.watch(DICT_DIR, (_eventType, filename) => {
      if (filename && !filename.endsWith('.json')) return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(async () => {
        try {
          currentScript = buildInjectSource();
          log(`辞書 (${filename || 'dict'}) の変更を検知しました。開いているウィンドウへ即時反映します...`);
          for (const session of sessions.values()) {
            await session.inject(currentScript).catch(() => {});
          }
          log('辞書のホットリロードが完了しました。');
        } catch (err) {
          log(`辞書リロードエラー (JSON 構文を確認してください): ${err.message}`);
        }
      }, 300);
    });
  } catch (err) {
    log(`辞書ファイル監視の開始に失敗しました: ${err.message}`);
  }
}

let pollTimer = null;

function cleanupAndExit(code) {
  if (pollTimer) clearInterval(pollTimer);
  if (dictWatcher) {
    try {
      dictWatcher.close();
    } catch {
      // Ignore
    }
  }
  for (const session of sessions.values()) {
    session.close();
  }
  sessions.clear();
  process.exit(code);
}

process.on('SIGINT', () => cleanupAndExit(0));
process.on('SIGTERM', () => cleanupAndExit(0));

log(`Antigravity 多言語化デーモンを起動しました (lang: ${LANG}, port: ${PORT})。接続待機中...`);
startDictWatcher();
await syncTargets();
if (!MODE_ONCE && !MODE_COLLECT) {
  pollTimer = setInterval(syncTargets, POLL_INTERVAL_MS);
}

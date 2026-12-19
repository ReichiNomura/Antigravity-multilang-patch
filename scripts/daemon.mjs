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
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.dirname(__dirname);
const INJECT_PATH = path.join(__dirname, 'inject.js');
const DICT_DIR = path.join(ROOT_DIR, 'dict');
const CONFIG_PATH = path.join(ROOT_DIR, 'config.json');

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
    log(isJa() ? `config.json 保存エラー: ${err.message}` : `Failed to save config.json: ${err.message}`);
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

function isJa() {
  return LANG === 'ja';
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
            this.onBindingCall(data.params.payload, this);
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
let globalEnabled = true;

async function broadcastEnabled(nextEnabled, sourceSession) {
  globalEnabled = Boolean(nextEnabled);
  log(
    isJa()
      ? `翻訳表示を切り替えました: ${globalEnabled ? `ON (${LANG})` : 'OFF (English)'}`
      : `Translation display toggled: ${globalEnabled ? `ON (${LANG})` : 'OFF (English)'}`
  );
  for (const session of sessions.values()) {
    const silent = Boolean(sourceSession && session.id !== sourceSession.id);
    await session
      .send('Runtime.evaluate', {
        expression: `window.__ANTIGRAVITY_JA_PATCH__?.setEnabled(${globalEnabled}, ${silent})`,
        awaitPromise: false,
        returnByValue: false,
      })
      .catch(() => {});
  }
}

async function handleLanguageBinding(payload, sourceSession) {
  const requested = typeof payload === 'string' ? payload.trim() : '';
  if (requested === 'toggle:true' || requested === 'toggle:false') {
    await broadcastEnabled(requested === 'toggle:true', sourceSession);
    return;
  }

  if (switchingLang) return;
  if (!SUPPORTED_LANGS[requested]) {
    return;
  }
  const nextLang = requested;
  if (nextLang === LANG) {
    if (!globalEnabled) {
      await broadcastEnabled(true, sourceSession);
    }
    return;
  }

  switchingLang = true;
  const prevLang = LANG;
  try {
    LANG = nextLang;
    globalEnabled = true;
    currentScript = buildInjectSource();
    saveConfigLang(LANG);
    log(
      isJa()
        ? `言語を切り替えました: ${prevLang} -> ${LANG} (${SUPPORTED_LANGS[LANG].label})`
        : `Language switched: ${prevLang} -> ${LANG}`
    );
    for (const session of sessions.values()) {
      await session.inject(currentScript).catch(() => {});
    }
  } catch (err) {
    LANG = prevLang;
    log(isJa() ? `言語切替エラー (${nextLang}): ${err.message}` : `Language switch error (${nextLang}): ${err.message}`);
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
      log(isJa() ? `CDP ポート ${PORT} に接続しました。` : `Connected to CDP port ${PORT}.`);
    }
  } catch {
    consecutiveFailures++;
    if (everConnected && consecutiveFailures >= DISCONNECT_EXIT_COUNT) {
      if (hasAntigravityWindow()) {
        log(
          isJa()
            ? 'CDP 切断を検知しましたが、ウィンドウがまだ存在するため自動終了を待機します。'
            : 'CDP disconnect detected, but a window is still open; waiting before auto-exit.'
        );
        consecutiveFailures = 0;
        return;
      }
      log(
        isJa()
          ? 'Antigravity の終了を検知したため、残存プロセスをクリーンアップしてデーモンを終了します。'
          : 'Antigravity exit detected; cleaning up remaining processes and stopping daemon.'
      );
      await shutdownWithApp(isJa() ? 'CDP 切断検知' : 'CDP disconnect detected', { forceOnlyIfNoWindow: true });
      return;
    }
    if (!everConnected && Date.now() - startedAt > STARTUP_TIMEOUT_MS) {
      log(
        isJa()
          ? `タイムアウト: ポート ${PORT} で Antigravity の CDP が見つかりませんでした。`
          : `Timeout: Antigravity CDP was not found on port ${PORT}.`
      );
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
      if (!globalEnabled) {
        await session
          .send('Runtime.evaluate', {
            expression: 'window.__ANTIGRAVITY_JA_PATCH__?.setEnabled(false, true)',
            awaitPromise: false,
            returnByValue: false,
          })
          .catch(() => {});
      }
      sessions.set(target.id, session);
      log(
        isJa()
          ? `翻訳 (${LANG}) を適用しました: ${formatTargetLabel(target)}`
          : `Applied translation (${LANG}): ${formatTargetLabel(target)}`
      );
    } catch (err) {
      session.close();
      log(
        isJa()
          ? `ターゲット接続スキップ (${formatTargetLabel(target)}): ${err.message}`
          : `Skipped target connection (${formatTargetLabel(target)}): ${err.message}`
      );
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
    console.log(isJa() ? '\n--- 未翻訳の英語 UI 文字列候補 ---' : '\n--- Untranslated English UI string candidates ---');
    for (const s of Array.from(allStrings).sort()) {
      console.log(`  "${s}": "",`);
    }
    cleanupAndExit(0);
  }

  if (MODE_ONCE) {
    log(isJa() ? '--once モードのため完了して終了します。' : 'Completed in --once mode; exiting.');
    cleanupAndExit(0);
  }
}

let dictWatcher = null;
let configWatcher = null;
let reloadTimer = null;

function startConfigWatcher() {
  if (MODE_ONCE || MODE_COLLECT) return;
  try {
    configWatcher = fs.watch(ROOT_DIR, (_eventType, filename) => {
      if (filename && filename.toLowerCase() !== 'config.json') return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(async () => {
        const nextLang = readConfigLang();
        if (!nextLang || nextLang === LANG) return;
        const prevLang = LANG;
        try {
          LANG = nextLang;
          globalEnabled = true;
          currentScript = buildInjectSource();
          log(
            isJa()
              ? `config.json の変更を検知しました: ${prevLang} -> ${LANG} (${SUPPORTED_LANGS[LANG].label})`
              : `config.json change detected: ${prevLang} -> ${LANG}`
          );
          for (const session of sessions.values()) {
            await session.inject(currentScript).catch(() => {});
          }
        } catch (err) {
          LANG = prevLang;
          log(isJa() ? `config.json リロードエラー: ${err.message}` : `config.json reload error: ${err.message}`);
        }
      }, 300);
    });
  } catch (err) {
    log(
      isJa()
        ? `config.json 監視の開始に失敗しました: ${err.message}`
        : `Failed to start config.json watcher: ${err.message}`
    );
  }
}

function startDictWatcher() {
  if (MODE_ONCE || MODE_COLLECT) return;
  try {
    dictWatcher = fs.watch(DICT_DIR, (_eventType, filename) => {
      if (filename && !filename.endsWith('.json')) return;
      clearTimeout(reloadTimer);
      reloadTimer = setTimeout(async () => {
        try {
          currentScript = buildInjectSource();
          log(
            isJa()
              ? `辞書 (${filename || 'dict'}) の変更を検知しました。開いているウィンドウへ即時反映します...`
              : `Dictionary (${filename || 'dict'}) change detected. Applying to open windows...`
          );
          for (const session of sessions.values()) {
            await session.inject(currentScript).catch(() => {});
          }
          log(isJa() ? '辞書のホットリロードが完了しました。' : 'Dictionary hot reload completed.');
        } catch (err) {
          log(
            isJa()
              ? `辞書リロードエラー (JSON 構文を確認してください): ${err.message}`
              : `Dictionary reload error (please check JSON syntax): ${err.message}`
          );
        }
      }, 300);
    });
  } catch (err) {
    log(
      isJa()
        ? `辞書ファイル監視の開始に失敗しました: ${err.message}`
        : `Failed to start dictionary watcher: ${err.message}`
    );
  }
}

let pollTimer = null;
let shuttingDown = false;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasAntigravityProcess() {
  if (process.platform !== 'win32') return false;
  try {
    const res = spawnSync(
      'powershell',
      ['-NoProfile', '-Command', "if (Get-Process -Name Antigravity -ErrorAction SilentlyContinue) { '1' }"],
      { encoding: 'utf8', windowsHide: true, timeout: 5000 }
    );
    return (res.stdout || '').trim() === '1';
  } catch {
    return false;
  }
}

function hasAntigravityWindow() {
  if (process.platform !== 'win32') return false;
  try {
    const res = spawnSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        "if (Get-Process -Name Antigravity -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 }) { '1' }",
      ],
      { encoding: 'utf8', windowsHide: true, timeout: 5000 }
    );
    return (res.stdout || '').trim() === '1';
  } catch {
    return false;
  }
}

async function stopAntigravityCleanly({ forceOnlyIfNoWindow = false } = {}) {
  if (MODE_ONCE || MODE_COLLECT || process.platform !== 'win32') return;
  if (!hasAntigravityProcess()) return;
  if (forceOnlyIfNoWindow && hasAntigravityWindow()) {
    log(
      isJa()
        ? 'ウィンドウが残っているため自動終了をスキップしました。'
        : 'A window is still open; skipped automatic termination.'
    );
    return;
  }

  if (!forceOnlyIfNoWindow) {
    log(isJa() ? 'Antigravity に通常終了を要求しています...' : 'Requesting Antigravity to close normally...');
    try {
      spawnSync('taskkill', ['/IM', 'Antigravity.exe'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
    } catch {
      // Proceed to wait/force check
    }
  }

  for (let i = 0; i < 6; i++) {
    if (!hasAntigravityProcess()) {
      log(isJa() ? 'Antigravity プロセスは正常に終了しました。' : 'Antigravity processes exited normally.');
      return;
    }
    await sleep(500);
  }

  if (forceOnlyIfNoWindow && hasAntigravityWindow()) {
    log(
      isJa()
        ? 'ウィンドウが再表示されたため強制終了をキャンセルしました。'
        : 'Window reappeared; canceled forced termination.'
    );
    return;
  }

  log(
    isJa()
      ? '残存している Antigravity プロセスツリーを終了しています...'
      : 'Terminating remaining Antigravity process tree...'
  );
  try {
    spawnSync('taskkill', ['/F', '/T', '/IM', 'Antigravity.exe'], { stdio: 'ignore', windowsHide: true, timeout: 8000 });
  } catch {
    // Ignore
  }
  await sleep(300);
  if (!hasAntigravityProcess()) {
    log(isJa() ? '残存プロセスのクリーンアップが完了しました。' : 'Remaining process cleanup completed.');
  } else {
    log(
      isJa()
        ? '警告: 一部の Antigravity プロセスが終了できなかった可能性があります。'
        : 'Warning: Some Antigravity processes may not have terminated.'
    );
  }
}

async function shutdownWithApp(reason, options = {}) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  log(isJa() ? `${reason}: クリーン終了を開始します...` : `${reason}: starting clean shutdown...`);
  await stopAntigravityCleanly(options);
  cleanupAndExit(0);
}

function startConsoleKeyListener() {
  if (MODE_ONCE || MODE_COLLECT) return;
  if (!process.stdin || !process.stdin.isTTY || typeof process.stdin.setRawMode !== 'function') return;
  try {
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      if (chunk === '\u0003' || chunk === 'q' || chunk === 'Q') {
        shutdownWithApp(isJa() ? '終了キー (Q / Ctrl+C) を検知しました' : 'Exit key (Q / Ctrl+C) detected', {
          forceOnlyIfNoWindow: false,
        });
      }
    });
  } catch {
    // Ignore if terminal does not support raw mode
  }
}

function cleanupAndExit(code) {
  if (pollTimer) clearInterval(pollTimer);
  try {
    if (process.stdin && process.stdin.isTTY && typeof process.stdin.setRawMode === 'function') {
      process.stdin.setRawMode(false);
    }
    process.stdin?.pause();
  } catch {
    // Ignore
  }
  if (dictWatcher) {
    try {
      dictWatcher.close();
    } catch {
      // Ignore
    }
  }
  if (configWatcher) {
    try {
      configWatcher.close();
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

process.on('SIGINT', () => {
  if (MODE_ONCE || MODE_COLLECT) {
    cleanupAndExit(0);
  } else {
    shutdownWithApp(isJa() ? 'SIGINT を検知しました' : 'SIGINT detected', { forceOnlyIfNoWindow: false });
  }
});
process.on('SIGTERM', () => {
  if (MODE_ONCE || MODE_COLLECT) {
    cleanupAndExit(0);
  } else {
    shutdownWithApp(isJa() ? 'SIGTERM を検知しました' : 'SIGTERM detected', { forceOnlyIfNoWindow: false });
  }
});

log(
  isJa()
    ? `Antigravity 多言語化デーモンを起動しました (lang: ${LANG}, port: ${PORT})。接続待機中...`
    : `Antigravity localization daemon started (lang: ${LANG}, port: ${PORT}). Waiting for connection...`
);
if (!MODE_ONCE && !MODE_COLLECT) {
  log(
    isJa()
      ? 'このウィンドウで [Q] または [Ctrl+C] を押すと、Antigravity 本体の残存プロセスごと終了します。'
      : 'Press [Q] or [Ctrl+C] in this window to stop Antigravity and all remaining processes.'
  );
}
startDictWatcher();
startConfigWatcher();
startConsoleKeyListener();
await syncTargets();
if (!MODE_ONCE && !MODE_COLLECT) {
  pollTimer = setInterval(syncTargets, POLL_INTERVAL_MS);
}

---
name: update-ja-patch
description: Antigravity のバージョンアップで発生した未翻訳文言や翻訳崩れを調査し、辞書（dict/*.json）や inject.js / daemon.mjs を安全に更新するスキル。
---

# Antigravity 日本語化パッチ 自動調査・更新手順

Antigravity 本体のアップデートにより、未翻訳の英語UIが増えた場合や、日本語化が効かなくなった場合に、以下の手順で調査・修正・検証を行う。

## 原則
- **アプリ本体は無改変**: `app.asar` や実行ファイルは一切書き換えない。修正対象はこのリポジトリ内のファイルのみ。
- **既存翻訳を壊さない**: 辞書編集時は JSON 構文を維持し、既存のキーを不要に削除しない。
- **除外対象を守る**: コードブロック（`pre`, `code`, Monaco エディタ）、ターミナル（xterm）、入力欄は翻訳しない設計を維持する。
- **ローカル限定**: CDP 接続は `127.0.0.1` のみ。

## ファイル構成と役割
- `daemon.mjs`: CDP 接続、辞書マージ、ホットリロード。`--collect` で未翻訳抽出、`--once` で1回注入。
- `inject.js`: ブラウザ側で動作する翻訳エンジン本体。
- `dict/ja.json`: カタログ外ハードコード文言（`"exact"` / `"patterns"`、最優先）。
- `dict/swarm-ja.json`: Swarm などの機能別辞書（`"exact"` / `"patterns"`）。
- `dict/i18n-overrides.json`: 公式 i18n カタログの未翻訳・上書き用。
- `dict/catalog-ja.json`: 公式 i18n カタログベース。
- `dict/catalog-patterns.json`: カタログ由来パターン。

## 手順

### 1. 症状の確認と未翻訳文字列の収集
1. 現在のリポジトリ状態（`git status`）を確認する。
2. 日本語化モード（`launch-ja.bat`）で Antigravity がポート `9222` で起動している場合、以下で未翻訳文字列を収集する。
   ```bash
   node daemon.mjs --port 9222 --collect
   ```
3. 接続できない場合は、ユーザーに「一度 Antigravity を終了し、`launch-ja.bat`（または作成したショートカット）から起動して、翻訳したい画面を開いた状態にする」よう依頼する。

### 2. 原因の切り分け
- **A. 一部のUIが英語のまま（未翻訳文言の増加）**
  - 収集した文字列を分類する：
    - 機能固有・ハードコードUI → `dict/ja.json` の `"exact"` / `"patterns"`
    - Swarm 関連 → `dict/swarm-ja.json`
    - 公式 i18n の未翻訳／訳語改善 → `dict/i18n-overrides.json`
  - 動的数値や名前を含む文言は `"patterns"`（正規表現）で追加し、過度な誤爆が起きないよう境界を明確にする。
- **B. 全く日本語化されない（翻訳崩れ・停止）**
  - `node daemon.mjs --port 9222 --once` の出力・エラーを確認する。
  - `inject.js` 内のセレクタ、`/i18n/en.json` 等の fetch インターセプト処理、DOM 監視ロジックが Antigravity の新バージョンと合っているか確認する。
  - `launch-ja.ps1` の起動引数や `Antigravity.exe` のパス変更がないか確認する。
  - 辞書ファイルに JSON 構文エラーがないか確認する。

### 3. 修正の実施
- 必要な最小限の箇所だけ `dict/*.json` または `inject.js` / `daemon.mjs` を更新する。
- `dict/ja.json` と `dict/i18n-overrides.json` はホットリロード対応なので、保存すると起動中の Antigravity に即座に反映される。

### 4. 検証
1. 全辞書ファイルの JSON 構文チェックを行う。
   ```powershell
   Get-ChildItem dict\*.json | ForEach-Object { Get-Content $_.FullName -Raw | ConvertFrom-Json | Out-Null; "OK: $($_.Name)" }
   ```
2. `daemon.mjs` と `inject.js` の構文チェックを行う。
   ```bash
   node --check daemon.mjs
   node --check inject.js
   ```
3. 変更内容を `git diff` で確認する。

### 5. 報告
- 更新したファイル、追加・修正した翻訳件数、原因の概要を簡潔に報告する。
- 未解決の箇所（アプリ側の根本仕様変更など、AIだけでは対応できない点）があれば明記する。

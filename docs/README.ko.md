# Antigravity Desktop App 다국어 패치 (비침습 CDP 방식)

[日本語](../README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | **한국어**

앱 본체 파일을 전혀 수정하지 않고 Google Antigravity 데스크톱 앱(Electron 버전)의 UI를 다국어로 번역하는 경량 패치입니다.

## 특징

- **다국어 지원**: 일본어(`ja`), 중국어 간체(`zh-CN`), 중국어 번체(`zh-TW`), 한국어(`ko`)를 지원합니다. 최초 실행 시 언어 선택 화면이 표시되며, 선택한 언어가 이후 기본 언어로 저장됩니다.
- **하이브리드 번역 엔진**: Antigravity에 내장된 공식 i18n 카탈로그가 있으면 자동 적용하고, 미번역 항목과 하드코딩된 문구를 로컬 사전(`dict/<lang>.json` 등)으로 보완합니다.
- **본체 무변경(비침습)**: `app.asar`나 실행 파일을 변경하지 않으므로 자동 업데이트 후에도 패치가 사라지지 않습니다.
- **외부 의존성 없음**: Node.js(v22+) 기본 내장 `WebSocket` / `fetch`만 사용합니다.
- **안전한 제외 필터**: 코드 블록(`pre`, `code`, Monaco 편집기), 터미널(xterm), 입력란은 번역 대상에서 제외합니다.
- **즉시 전환**: 앱 내에서 **`Alt + Shift + J`**를 눌러 **선택한 언어 / 영어**를 전환할 수 있습니다.
- **언어 순환 전환**: 앱 내에서 **`Alt + Shift + L`**을 누르면 지원 언어(`ja` → `zh-CN` → `zh-TW` → `ko`)가 순서대로 전환되며, `config.json`에 자동 저장되어 다음 실행 시 기본 언어로 적용됩니다.
- **사전 핫 리로드**: `dict/<lang>.json` 또는 재정의 사전을 편집하고 저장하면 실행 중인 Antigravity에 즉시 반영됩니다.
- **자동 종료**: Antigravity를 닫으면 데몬 프로세스도 자동으로 종료됩니다.

## 사용 방법

1. Antigravity가 이미 실행 중이라면 먼저 완전히 종료합니다(시스템 트레이 아이콘 포함).
2. **`launch.bat`**을 더블 클릭해 실행합니다.
3. **최초 실행 시에만 언어 선택 화면이 표시**됩니다(`ja` / `zh-CN` / `zh-TW` / `ko`). 선택 결과는 `config.json`에 저장되어 다음부터 자동으로 적용됩니다.
4. Antigravity가 시작되면 번역이 자동으로 적용됩니다.

※ 나중에 기본 언어를 변경하려면 **`select-lang.bat`**을 실행하세요. 실행 인자(`launch.bat -Lang ko` / `node daemon.mjs --lang ko`)로 일시 지정할 수도 있습니다.
※ 최초 실행 시 `Antigravity.exe` 아이콘을 사용하는 바로 가기(`Antigravity (Localized).lnk`)가 바탕 화면과 시작 메뉴에 자동 생성됩니다(콘솔은 최소화 상태로 실행).
※ 수동으로 생성하거나 다시 만들려면 **`scripts\create-shortcut.bat`**을 실행하세요(한 번 자동 생성된 뒤에는 삭제해도 다시 생성되지 않습니다).

## 사전 사용자 지정 (미번역 문구 추가)

1. 다국어 모드로 Antigravity를 실행한 상태에서 번역할 화면(예: 설정 창)을 엽니다.
2. **`scripts\collect-strings.bat`**을 실행하면 현재 화면에서 미번역된 영어 UI 문자열이 JSON 형식으로 표시됩니다.
3. 필요한 항목을 `dict/ko.json`의 `"exact"`(완전 일치) 또는 `"patterns"`(정규 표현식)에 추가하고 저장하면 실시간으로 반영됩니다.

## AI를 통한 자동 조사 및 번역 업데이트 (업데이트 대응)

Antigravity 버전 업데이트로 미번역 문구가 늘어나거나 번역이 깨진 경우에도 패치를 다시 다운로드하지 않고 본인 AI(Antigravity)로 조사·업데이트할 수 있습니다.

### 방법 A: 배치 파일로 프롬프트 복사 (권장)
1. 가능하면 다국어 모드로 Antigravity를 실행하고 미번역 화면을 열어 둡니다.
2. **`scripts\ai-repair.bat`**을 더블 클릭합니다(실행 중이면 미번역 문자열도 자동 수집합니다).
3. 복구·업데이트용 프롬프트가 클립보드에 복사되므로, Antigravity 채팅창에 **`Ctrl + V`**로 붙여 넣어 전송합니다.

### 방법 B: 내장 스킬 직접 사용
이 폴더를 Antigravity 워크스페이스로 연 상태에서 아래 스킬 문서를 참조해 업데이트하도록 지시할 수 있습니다.
* [.agents/skills/update-ja-patch/SKILL.md](.agents/skills/update-ja-patch/SKILL.md)

※ 미번역 문구 추가나 경미한 UI 구조 변경은 AI로 자동 대응할 수 있지만, CDP 사양이나 실행 방식의 근본적인 변경 등은 AI만으로 해결되지 않을 수 있습니다.

## 보안 설계

- CDP(Chrome DevTools Protocol) 포트는 `127.0.0.1`(로컬호스트 한정)에서만 대기합니다.
- 외부 네트워크 통신을 전혀 수행하지 않습니다.

## 제거

앱 본체를 전혀 수정하지 않았으므로 이 폴더(`Antigravity-multilang-patch`)를 삭제하기만 하면 완전히 원상 복구됩니다.

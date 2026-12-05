# Manatan Fork Architecture

This document describes the **currently implemented** architecture on this branch (grounded in repo-relative paths and line numbers) and clearly separates **planned** extension points from future roadmap stages. Nothing listed under **Planned Extension Points** exists in the codebase yet.

## Repository Map (Implemented)

- **`WebUI/`** — React 19 + Vite 7 + TypeScript 5.9 frontend (`WebUI/package.json`, `WebUI/vite.config.ts`, `WebUI/vitest.config.ts`).
  - `WebUI/src/Manatan/` — Manatan-specific overlay, OCR manager (`OCRManager.tsx`), dictionary popup (`components/YomitanPopup.tsx`, `components/DictionaryView.tsx`), settings modal (`components/SettingsModal.tsx`, `components/ProfileSettingsSection.tsx`, `components/SecretInputField.tsx`), setup wizard (`components/SetupWizard.tsx`), state provider (`context/OCRContext.tsx`), storage & profile services (`services/ServerMetaStorage.ts`, `services/profileStoreLogic.ts`, `services/profileStore.ts`, `services/secretStore.ts`), and utilities (`utils/api.ts`, `utils/anki.ts`, `utils/japaneseFurigana.ts`, `utils/sentenceField.ts`, `utils/language.ts`, `utils/lookupTrigger.ts`, `utils/contextMenuTrigger.ts`).
  - `WebUI/src/features/` — Suwayomi/Manatan feature modules (`anime`, `browse`, `chapter`, `dictionary`, `library`, `ln`, `manga`, `reader`, `settings`, `sync`, `tracker`, etc.).
- **Rust workspace (`Cargo.toml`)** — Edition 2024, `rust-version = "1.88.0"`, pinned in CI to `1.100.0` via [rust-toolchain.toml](../../rust-toolchain.toml).
  - `bin/manatan/` — Desktop binary (egui status window or `--headless`), embeds WebUI assets (`FrontendAssets`), `Suwayomi-Server.jar`, and optionally the custom JRE + JogAmp natives (`--features embed-jre`).
  - `bin/manatan_android/` — Android `cdylib` (`NativeActivity` + optional `--features native_webview` with `WebviewActivity` / `ManatanNative` bridge).
  - `crates/yomitan-server/` — Local Yomitan dictionary SQLite DB, deinflector, prefix lookup, dictionary management, and word audio proxying.
  - `crates/ocr-server/` — Google Lens OCR client, bounding-box merging, SQLite result cache (`ocr-cache.db`), and chapter preprocessing jobs.
  - `crates/audio-server/` — HLS audio clip extraction to WAV for anime sentence audio.
  - `crates/novel-server/` — Light novel EPUB, metadata, progress, and category persistence (sled DB + static asset serving).
  - `crates/sync-server/` — Google Drive OAuth sync backend and sled state store.
- **Closed static library (`manatan-server-public`)** — Referenced in [Cargo.toml](../../Cargo.toml) (`L80`, git rev `c0f1c9696bf8bdacfa3663a5b1d863d0a77fc428`). Downloads prebuilt `libmanatan_server.a` / `manatan_server.lib` at build time from KolbyML's unpinned `stable` release tag and provides the core Suwayomi/anime/manga API router (`build_router_without_cors`).
- **Suwayomi JAR and embedded JRE** — [Makefile](../../Makefile) downloads `Suwayomi-Server-v2.1.2071.jar` (`L387-393`) and builds a stripped Java 21 runtime via `jlink` (`L368-385`, reused in `.github/workflows/jre.yml` and `.github/workflows/fork-artifacts.yml`).
- **Android packaging** — The Gradle app under `android/` compiles the original Java sources into DEX, uses the original launcher resources and packages `assets/webui.tar`, `assets/Suwayomi-Server.jar` and `assets/jre.tar.gz`. Each flavor builds its own `lib/arm64-v8a/libmanatan_android.so` with cargo-ndk. NativeWebview enables `native_webview`; Browser uses the default features. Java and the NativeActivity glue retain namespace `com.mangatan.app`. Intents target the runtime application ID `com.mangatan.app.fork`, including browser handoffs through the shim. Android update checks read only fork release metadata, and the native downloader accepts only this flavor's APK from a fork release URL. CI artifacts are installed manually.

## Runtime Topology (Implemented)

```mermaid
flowchart LR
    WebUI["WebUI (Browser / Android WebView)"]
    Server["Unified Axum Server<br/>0.0.0.0:4568<br/>Mirrored-origin CORS + credentials, no auth"]
    Yomitan["yomitan-server<br/>/api/yomitan"]
    OCR["ocr-server<br/>/api/ocr"]
    Audio["audio-server<br/>/api/audio"]
    Novel["novel-server<br/>/api/novel"]
    Sync["sync-server<br/>/api/sync"]
    Core["manatan-server-public<br/>merged routes + GraphQL/REST"]
    Suwayomi["Suwayomi-Server JVM<br/>127.0.0.1:4566"]
    Anki["AnkiConnect<br/>127.0.0.1:8765"]
    External["Google Lens / Google Drive / Jimaku"]

    WebUI <-->|"HTTP / WS + static SPA"| Server
    WebUI -->|"Direct fetch (AnkiConnect / Jimaku)"| Anki
    WebUI -.->|"Direct fetch (Jimaku subs)"| External
    Server --> Yomitan
    Server --> OCR
    Server --> Audio
    Server --> Novel
    Server --> Sync
    Server --> Core
    Core <-->|"MANATAN_JAVA_URL"| Suwayomi
    Audio -->|"HLS playlist fetch (MANATAN_SUWAYOMI_URL)"| Suwayomi
    OCR -->|"Page image fetch (127.0.0.1:4568)"| Server
    OCR -->|"Lens HTTPS"| External
    Sync -->|"Drive OAuth"| External
```

## Key Flows (Implemented)

### Dictionary Lookup
- **Client:** `lookupYomitan` (`WebUI/src/Manatan/utils/api.ts`) calls `GET /api/yomitan/lookup?text=...&index=...&group=...&language=...&resolution=...`.
  - `index` is a **UTF-8 byte offset** (computed via `TextEncoder`).
  - `resolution` is optional (`word`, `character`, or `letter`; omitted defaults to character scanning for backward compatibility).
  - `matchLen` returned per term is measured in **characters** (`crates/yomitan-server/src/lookup.rs`, `crates/yomitan-server/src/handlers.rs`).
- **Word-boundary policy (`WebUI/src/Manatan/utils/wordBoundary.ts`):**
  - Shared helper `prepareLookupRequest` is used across all four lookup call sites: manga `TextBox.handleInteract`, LN `useTextLookup`, anime `AnimeVideoPlayer.performSubtitleLookup` (and `handleDictionaryWordClick`), and `YomitanPopup.handleWordClick`.
  - Per-profile settings `scanResolution` (`'' | 'word' | 'character'`, default `''` Auto) and `searchResolution` (`'' | 'word' | 'letter'`, default `''` Auto) persist through the ADR-05 profile snapshot shape (`manatan_profile_settings_v1:<id>`).
  - Auto defaults to `'word'` for spaced languages (Portuguese, Spanish, English, etc.) and `'character'` / `'letter'` for Japanese, Chinese, Cantonese, Korean, and blank/unknown; explicit overrides always win.
  - In word mode, `buildLookupSelection` re-anchors to the word start, preserves internal word connectors (`'`, `’`, `-`, `‐`, `‑`), and clamps to the active line.
- **Server:** `LookupService::search_with_resolution` (`crates/yomitan-server/src/lookup.rs`) snaps `cursor_offset` to a UTF-8 char boundary:
  - In `LookupResolution::Word` mode, `collect_word_bounded_prefixes` scans up to `WORD_SCAN_MAX_WORDS` (6) words and `WORD_SCAN_MAX_CHARS` (64) characters, trying word-bounded candidates from longest down so phrasal/multi-word entries (e.g. `"look up"` in `"look up the word"`) still match while never matching mid-word, with language-specific deinflection applied per candidate.
  - In `LookupResolution::Character` mode, the existing 24-character (`CHAR_SCAN_MAX_CHARS`) prefix scan is unchanged.
- **Language-agnostic text handling:**
  - `cleanPunctuation` (`WebUI/src/Manatan/utils/api.ts`) runs only for no-space languages when `language` is passed.
  - `TextBox.tsx` joins multi-line OCR text with script-aware `lineSeparator` (`joinOcrLines` / `joinDisplayLinesWithOffsetMap`).
  - Single shared no-space language list: `WebUI/src/Manatan/utils/noSpaceLanguages.json` (`japanese`, `chinese`, `cantonese`, `thai`, `lao`, `khmer`), imported by TypeScript (`WebUI/src/Manatan/utils/language.ts`) and embedded at compile time by Rust (`crates/ocr-server/src/language.rs` via `include_str!`).
- **Shared popup UI:** `DictionaryView` (`WebUI/src/Manatan/components/DictionaryView.tsx`) is shared by `YomitanPopup` (manga + LN, mounted once globally in `WebUI/src/Manatan/OCRManager.tsx`), `AnimeVideoPlayer`, and `Dictionary.tsx`.

### OCR
- **Engine:** `crates/ocr-server` uses Google Lens exclusively via `chrome_lens_ocr::LensClient` (`crates/ocr-server/src/logic.rs`).
- **Language hint:** `OcrLanguage::lens_language_hint` (`crates/ocr-server/src/language.rs`) keeps `"jp"` for Japanese (unchanged from upstream; switching to `"ja"` is unverified against the live endpoint) and maps all other `OcrLanguage` variants to BCP 47 / ISO 639 codes (e.g., `"en"`, `"pt"`, `"es"`, `"yue"`).
- **Script-aware merging & post-processing:** `crates/ocr-server/src/word_boundary.rs` + `merge.rs` join same-row fragments by script and pixel-relative gap ratio (`CONTINUATION_GAP_RATIO = 0.18`) when `add_space_on_merge` is `None` (honoring explicit `Some(true)` as `' '` and `Some(false)` as `""`), join hyphenated line-breaks and apostrophe elisions (`l'` + `esprit`), and respect punctuation and unspaced script rules. `post_process_text` (`crates/ocr-server/src/logic.rs`) preserves exact whitespace stripping for no-space languages and strips spaces only between unspaced characters for all other languages.
- **Known limitation (Stage 3):** Typographic line-break hyphenation (`pala-` + `vra`) joins as `pala-vra` (keeping the hyphen so true compounds such as `bem-estar` survive); de-hyphenation is not performed in Stage 3.
- **Hardcoded loopback image fetch:** `fetch_and_process_internal` rewrites image URLs to `http://127.0.0.1:4568` (`crates/ocr-server/src/logic.rs:524-532`), and proxy/settings lookups also target `http://127.0.0.1:4568` (`L52,109`).
- **Result & cache keys:** Output is flat `OcrResult { text, tightBoundingBox, isMerged, forcedOrientation }` (`crates/ocr-server/src/logic.rs:158-169`). SQLite persistence (`ocr-cache.db`, `crates/ocr-server/src/state.rs:52-88`) keys entries via `get_cache_key` (`logic.rs:182-218`) as `lang/<language>/<path>` (stripping `sourceId`, with no engine dimension). WebUI's in-memory `ocrCache` (`WebUI/src/Manatan/context/OCRContext.tsx:163`, `WebUI/src/Manatan/components/ImageOverlay.tsx:202`) is keyed only by `img.src`.

### Settings Persistence, Profiles & Device-Local Secrets
- Settings remain a flat `Settings` interface with `DEFAULT_SETTINGS` (`WebUI/src/Manatan/types.ts:82-193,317-435`), consumed via `useOCR().settings` unchanged.
- **Profile store (`WebUI/src/Manatan/services/profileStoreLogic.ts`, `WebUI/src/Manatan/services/profileStore.ts`, wired in `WebUI/src/Manatan/context/OCRContext.tsx`):**
  - Registry stored in Suwayomi global metadata key `manatan_profiles_v1` (`{ version: 1, activeProfileId, profiles: [{ id, name, language, settingsKey, dictionaryProfileId, createdAt, updatedAt }] }`).
  - Per-profile settings snapshots stored under `manatan_profile_settings_v1:<id>` with device/window-only keys (`DEVICE_ONLY_SETTINGS_KEYS`, persisted locally in `localStorage` under `manatan.device_settings.v1`) stripped out.
  - `manatan_settings_v1` remains the mirror of the active profile's effective settings and the fallback when a profile snapshot is missing. One-time migration turns legacy `manatan_settings_v1` (or `localStorage` `mangatan_settings_v3`) into the undeletable `default` profile named after its `yomitanLanguage`.
  - Per-profile dictionary enable/priority state is stored under `manatan_profile_dictionaries_v1:<dictionaryProfileId>` and applied on profile switch via `POST /api/yomitan/manage` (`Toggle` / `Reorder`), never `/api/yomitan/reset`, with rollback on failure so the UI never receives half-applied state.
  - Per-profile LN reader settings are namespaced under `manatan_ln_settings_by_language_v1:<profileId>` (migrated from `manatan_ln_settings_by_language_v1` for `default`, wired in `WebUI/src/features/ln/reader/hooks/useLnSettings.ts` and carried through Google Drive sync in `WebUI/src/features/sync/services/SyncService.ts`).
  - Profile management UI lives in `WebUI/src/Manatan/components/ProfileSettingsSection.tsx` (mounted at the top of `WebUI/src/Manatan/components/SettingsModal.tsx`), and `WebUI/src/Manatan/components/SetupWizard.tsx` selects or creates a profile per language instead of calling `/api/yomitan/reset`.
- **Device-local `secretStore` (`WebUI/src/Manatan/services/secretStore.ts`, UI component `WebUI/src/Manatan/components/SecretInputField.tsx`):**
  - Backed by `localStorage` key `manatan.secrets.v1` with `get`/`set`/`delete`/`has` wrapped in `try/catch` and prototype-key guards.
  - Shared across profiles on the device, never written to global metadata, profile snapshots, backups, or sync, and not wiped by "reset to defaults". `jimakuApiKey` remains untouched in `Settings` for backwards compatibility.

### Anki Export
- Direct browser `fetch` JSON-RPC calls to AnkiConnect (`WebUI/src/Manatan/utils/anki.ts:34-55`, default `http://127.0.0.1:8765`).
- Note construction lives in two places:
  - `AnkiButtons` in `WebUI/src/Manatan/components/DictionaryView.tsx:368-735` (reads `context ?? dictPopup.context`, uses `mapSentenceFieldValue` and `needsSentenceFuriganaMapping`).
  - `AnimeVideoPlayer` in `WebUI/src/features/anime/reader/components/AnimeVideoPlayer.tsx:2720-2820` (adds video frame capture and HLS sentence audio capture).
- Shared sentence formatting (`Sentence`, `Sentence Furigana`, `Sentence with Bold Word`, `Sentence Furigana with Bold Word` with ruby-safe bolding) lives in `WebUI/src/Manatan/utils/sentenceField.ts`, paired with `buildSentenceFuriganaFromLookup` in `WebUI/src/Manatan/utils/japaneseFurigana.ts:309-360`.

### Audio Clip Extraction
- `POST /api/audio/clip` (`crates/audio-server/src/lib.rs:12`, `crates/audio-server/src/handlers.rs:90-217`) fetches HLS playlists from `MANATAN_SUWAYOMI_URL` (default `http://127.0.0.1:4566`, `crates/audio-server/src/state.rs:10-11`).
- Supports unencrypted HLS streams only (`handlers.rs:167-169`), decodes AAC/ISOMP4 segments via `symphonia` (`crates/audio-server/Cargo.toml:19`), caps clip length at 30 seconds (`MAX_DURATION_SECONDS = 30.0`, `handlers.rs:32`) and 128 segments, and returns 16-bit PCM WAV (`audio/wav`). There is no FFmpeg integration in the public Rust code.

### Router Wiring in Both Binaries
- **Desktop (`bin/manatan/src/main.rs:1184-1225`):**
  - Builds `manatan_server_public` state and `build_router_without_cors`.
  - Instantiates `manatan_ocr_server`, `manatan_yomitan_server`, `manatan_audio_server`, `manatan_sync_server`, `manatan_novel_server`, and `/api/system` (`/version`).
  - Nests `/api/ocr`, `/api/audio`, `/api/sync`, `/api/novel`, `/api/system`, `/api/yomitan`, merges `manatan_router`, attaches `serve_react_app` fallback, applies `CorsLayer` (`AllowOrigin::mirror_request()`, `allow_credentials(true)`), and binds `0.0.0.0:4568` (`--host`/`MANATAN_HOST`, `--port`/`MANATAN_PORT`).
- **Android (`bin/manatan_android/src/lib.rs:1240-1288`):**
  - Instantiates the same five crate routers plus `manatan_router`.
  - Registers `/api/v1/webview`, `/api/system/version`, `/api/system/download-update`, and `/api/system/install-update`; mounts `/api/sync` and `/api/novel` via `.nest(...)` and `/api/ocr`, `/api/yomitan`, `/api/audio` via `.nest_service(...)`; merges `manatan_router`; attaches `serve_react_app` fallback reading from `WEBUI_DIR`; applies the same `CorsLayer`; and binds `0.0.0.0:4568`.
- **Individual crate CORS:** `yomitan-server` also applies `CorsLayer::permissive()` (`crates/yomitan-server/src/lib.rs:49`); `novel-server` (`crates/novel-server/src/lib.rs:33-36`) and `sync-server` (`crates/sync-server/src/lib.rs:20-23`) apply `allow_origin(Any)` / `allow_methods(Any)` / `allow_headers(Any)`. Because the server binds `0.0.0.0` with no auth and open CORS, BYOK API keys must never be stored or proxied server-side.

## Planned Extension Points (Not Yet Implemented)

All items below are **planned** roadmap work and do not exist in the current codebase:

- **AI explanation box (Planned — Stage 4):** `WebUI/src/Manatan/ai/` direct-`fetch` BYOK client + context-level state store, rendered as `AiExplanationBox` inside `WebUI/src/Manatan/components/DictionaryView.tsx` before the results list (`~L1321`), matching Manatan's existing popup styling and reaching manga/LN/anime/dictionary from one insertion point.
- **`OcrEngine` seam & model downloader (Planned — Stage 5A):** Introduce `trait OcrEngine` and an engine registry in `crates/ocr-server` (`create_router(cache_dir, engines)` in both binaries), move Lens behind `LensEngine`, add `engine` to SQLite cache keys (`engine/{id}/lang/{lang}/...`) and WebUI `ocrCache`, expose `GET /engines`, and add a pinned SHA-256-verified downloader. Subsequent local engines plug into this seam: shared Rust Paddle via ONNX Runtime `ort` (Stages 5B desktop / 5D Android), official Google ML Kit v2 on Android (Stage 5E), and MPL-2.0 ScreenAI via `arrow-poppa/screenai_ocr` (Stage 5F).
- **AI subtitles (Planned — Stage 6):** Add HLS audio chunk extraction job endpoints (`POST/GET/DELETE /api/audio/transcribe-jobs`) in `crates/audio-server` (no API keys sent to the server) plus a WebUI `WebUI/src/Manatan/transcription/` queue with IndexedDB caching and `source: 'ai'` subtitle track injection in `AnimeVideoPlayer`.

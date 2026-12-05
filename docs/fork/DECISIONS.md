# Manatan Fork Architecture Decisions (ADR Log)

Short record of fork-level product, architecture, and workflow decisions.

---

### ADR-01: Build on the Public MIT Source Base
- **Date:** 2026-12-02
- **Decision:** Base `arrow-poppa/Manatan` strictly on the public MIT Manatan source repository.
- **Rationale:** The shipped v6 binaries come from a private repo; the public repo is MIT-licensed and auditable, keeps the fork MIT, and avoids patching or reverse-engineering closed binaries to bypass membership gating.
- **Rejected alternatives:** Patching closed v6 APKs/bundles or redistributing decompiled proprietary v6 code.

### ADR-02: CI-Only Verification (No Local Builds, Type-Checks, Lints, or Tests)
- **Date:** 2026-12-02
- **Decision:** Run all Rust builds/clippy/sort/tests and all WebUI type-checks/lints/tests/builds in GitHub Actions; restrict local operations to reading code, `git`, `gh`, `rg`, `git diff --check`, and `yarn add -D ... --ignore-scripts`.
- **Rationale:** The development machine is RAM-constrained and would OOM under `cargo` or `tsc`/`eslint`/`vite`. CI provides reproducible Linux/Android runners and downloadable test artifacts.
- **Rejected alternatives:** Local Rust/Node compilation or running `vitest`/`tsc` locally.

### ADR-03: `feat/*` Branches Without PRs, Merged `--no-ff` into `master`
- **Date:** 2026-12-02
- **Decision:** Develop each roadmap stage on a dedicated `feat/<stage>` branch pushed to `origin`, skip GitHub Pull Requests, and merge directly into fork `master` with `git merge --no-ff` once CI is green, reviewed, and approved by the user. Child branches take parent updates by merge, never rebase. Stage branches are kept after merging. Short-lived docs-only branches (for example `feat/fork-docs`) are deleted after merging.
- **Rationale:** Eliminates PR boilerplate in a single-owner/two-agent fork while preserving clean stage-level merge history and keeping stacked child branches valid without history rewrites or force-pushes.
- **Rejected alternatives:** Squash merges (which orphan stacked child branches and force rebases), direct commits to `master`, and mandatory GitHub PRs for every stage.

### ADR-04: GitHub Noreply Commit Identity
- **Date:** 2026-12-02
- **Decision:** Configure repository-local Git commits to use `arrow-poppa` and `184733469+arrow-poppa@users.noreply.github.com`, with no personal names or private emails anywhere in commits or docs.
- **Rationale:** Keeps public fork commit history and documentation privacy-safe and consistent across agents and worktrees.
- **Rejected alternatives:** Personal email addresses or system hostnames (`user@host.(none)`).

### ADR-05: Multi-Key Profile Data Shape (`manatan_profiles_v1` / Per-Profile Keys / Mirror)
- **Date:** 2026-12-02
- **Decision:** Store Stage 2 settings profiles in Suwayomi global metadata using the v6-compatible layout discovered during Stage R: `manatan_profiles_v1` (profile index + active profile ID), `manatan_profile_settings_v1:<id>` (each profile's settings blob), and a `manatan_settings_v1` mirror of the active profile.
- **Rationale:** Keeps the index compact, avoids duplicating large settings blobs inside one monolithic key, preserves backwards compatibility with `manatan_settings_v1` consumers and rollback paths, and matches the established v6 schema.
- **Rejected alternatives:** Storing every profile's full settings blob inside a single `manatan_profiles_v1` JSON array.
- **Profiles implementation note:** Because this server does not implement v6's `/api/popup-dictionary/profile`, per-profile dictionary enable/priority state is stored in global metadata under `manatan_profile_dictionaries_v1:<dictionaryProfileId>` and applied on switch via `POST /api/yomitan/manage` (`Toggle`/`Reorder`, never `/api/yomitan/reset`). Device/window-only keys (`DEVICE_ONLY_SETTINGS_KEYS`) are stripped from profile snapshots and stored locally in `localStorage` (`manatan.device_settings.v1`). LN reader settings are namespaced under `manatan_ln_settings_by_language_v1:<profileId>` with a mirror on `manatan_ln_settings_by_language_v1` and `profile:<profileId>:<lang>` keys carried by `SyncService`.
- **Known limitations:**
  - A timeout aborts the client request but is not a server rollback: a request already being processed may still commit after a newer retry. Ordering after a timeout is not guaranteed without server-side revisions or conditional writes.
  - Sync provenance is per payload: one modern `profile:` key anywhere suppresses the plain LN values of every book, including pure legacy books. Plain-only clients' LN edits are not imported once a modern client has synced.
  - Book `languageSettings` snapshots are merged first-wins, not newest-wins. This predates the fork.
  - Profile switches, the active profile, and dictionary enable/priority state are global to the server, so clients sharing one server share them.
  - `install-language` without `additive` keeps upstream's "skip if any dictionary exists" behaviour.

### ADR-06: Device-Local `secretStore` for BYOK API Keys
- **Date:** 2026-12-02
- **Decision:** Store all fork BYOK API keys (AI explanations, AI subtitles) exclusively on-device in `localStorage` (`manatan.secrets.v1` via `WebUI/src/Manatan/services/secretStore.ts`), shared across profiles, and call provider endpoints directly from the WebUI via `fetch`.
- **Rationale:** The Rust server binds `0.0.0.0` with no authentication and mirrored-origin CORS (`bin/manatan/src/main.rs:1191-1225`), and Suwayomi global metadata is exported in backups/sync and wiped on reset. Storing or proxying keys server-side would expose user credentials.
- **Rejected alternatives:** Storing BYOK keys in `manatan_settings_v1` / profile metadata or proxying LLM/ASR requests through the Rust server.

### ADR-07: Shared Paddle Local OCR via ONNX Runtime (`ort`) on Desktop and Android
- **Status:** Superseded by ADR-12 (2026-12-05) for Android Paddle; desktop Paddle on `ort` still stands.
- **Date:** 2026-12-02
- **Decision:** Implement one Rust `PaddleEngine` using `ort` (`load-dynamic`) shared by both desktop (Stage 5B) and Android (Stage 5D), loading official MIT-licensed ONNX Runtime binaries (`microsoft/onnxruntime`, packaged in Android Gradle `jniLibs` and downloaded pinned/hashed on desktop) and Apache-2.0 PaddlePaddle ONNX models from pinned Hugging Face revisions.
- **Rationale:** Eliminates duplicate OCR pipelines and JNI OCR glue, matches the v6 survey finding (`libonnxruntime.so` + pinned HF ONNX models), and removes reliance on unlicensed prebuilt NCNN `.so` files.
- **Rejected alternatives:** Chimahon's NCNN Android JNI pipeline (`Chimahon/chimahon-local-models` prebuilt `libpaddle_ocr.so`/`libomp.so`/`libc++_shared.so`, which declare no license and ship no source).

### ADR-08: Official Google ML Kit Text Recognition v2 on Android
- **Date:** 2026-12-02
- **Decision:** Support official Google ML Kit Text Recognition v2 on Android (Stage 5E) covering all five scripts (Latin, Chinese, Devanagari, Japanese, Korean), defaulting to the thin Play Services artifacts with on-demand `ModuleInstallClient`.
- **Rationale:** Uses an official, documented Android SDK with small APK footprint; devices without Google Play Services are covered by the shared Rust Paddle ONNX engine (Stage 5D).
- **Rejected alternatives:** Bundling all five ML Kit models unconditionally in the APK, or relying on unofficial OCR wrappers.
- **Update (2026-12-05):** On Android, ML Kit runs in a separate `:ocr` process that is stopped on engine switch/idle, because on-device benches measured 73–88 MB that `TextRecognizer.close()` never returns in-process.

### ADR-09: ScreenAI via MPL-2.0 `arrow-poppa/screenai_ocr` and Direct Per-Device CIPD Downloads
- **Date:** 2026-12-02
- **Decision:** Prototype and integrate Chrome ScreenAI OCR (Stage 5F, spike-first) through the MPL-2.0 C++ reimplementation `arrow-poppa/screenai_ocr` behind the Stage 5A `OcrEngine` seam on desktop and Android. Each device downloads only the pinned, SHA-256-verified base files plus its active profile script packs directly from Google's CIPD (`chromium/third_party/screen-ai/<os>-<arch>`) via HTTP Range requests against the zip central directory.
- **Rationale:** Avoids redistributing or re-hosting Google's proprietary ScreenAI model weights while keeping the engine itself open-source (MPL-2.0, preserving headers and recorded in `NOTICE`) and minimizing per-device download size.
- **Rejected alternatives:** Re-hosting Google ScreenAI archives on fork GitHub Releases (declined on licensing grounds) or embedding Google model files in CI artifacts/caches.

### ADR-10: Reject Google Lens On-Device Engine (LODE)
- **Date:** 2026-12-02
- **Decision:** Permanently exclude Google's Lens On-Device Engine (LODE) from the fork, regardless of the Stage 5F ScreenAI spike outcome.
- **Rationale:** Stage R confirmed that official Manatan v6's Android "Local OCR" is LODE, which carries no open-source license, ships no source code, and is only obtainable via third-party re-hosts. If the ScreenAI spike fails, the fork falls back to official ML Kit + Paddle ONNX.
- **Rejected alternatives:** Extracting or re-hosting LODE binaries from v6 APKs or third-party mirrors.

### ADR-11: Migrate Android Packaging to Gradle + `cargo-ndk`
- **Implemented in Stage 5C** on `feat/android-gradle-glm`. See [Android phone builds](CI.md#android-phone-builds) for signing, upstream asset availability and installation.
- **Date:** 2026-12-02
- **Decision:** Replace `kolbyml/cargo-apk2` with a standard Android Gradle app module plus `cargo-ndk` compiling `libmanatan_android.so` (Stage 5C), using side-by-side `applicationId` `com.mangatan.app.fork` ("Manatan Fork") and CI signing (fork keystore secrets with debug-key fallback).
- **Rationale:** `kolbyml/cargo-apk2` returns 404, upstream `mzdk100/cargo-apk2` is incompatible with `bin/manatan_android/Cargo.toml`, and Gradle is required to cleanly package Android `jniLibs` (`libonnxruntime.so`) and official ML Kit dependencies while preserving `NativeActivity`, `WebviewActivity`, `MangatanService`, `AnkiBridge`, and both product flavors.
- **Rejected alternatives:** Forking and patching `mzdk100/cargo-apk2` or dropping Android builds.

### ADR-12: Paddle on NCNN for Android; ONNX Runtime for IndraOCR and Desktop Paddle; One Shared Runtime per Family
- **Date:** 2026-12-05
- **Decision:** On Android, Paddle OCR runs on Tencent NCNN (official `ncnn-20260526-android`, BSD-3, pinned and hashed) with the owner's FP16 model conversions (`arrow-poppa/chimahon` release `ocr-models-v1`, Apache-2.0 derivatives). IndraOCR (both platforms) and desktop Paddle run on ONNX Runtime (`ort`). One Rust Paddle pipeline (pre/post-processing) sits behind an inference-backend trait (`OrtBackend` on desktop, `NcnnBackend` on Android). Each runtime family is shared process-wide: one ORT environment for all ONNX models; one NCNN runtime (thread pool, one locked blob allocator, per-thread workspace allocators, one `Net` per model file) for all NCNN models. Only one local OCR engine is resident at a time: switching engine unloads the previous engine's sessions/nets and returns memory to the OS (`mallopt(M_PURGE)` on Android) before the new engine loads.
- **Rationale:** A fair on-device A/B (`arrow-poppa/screenai_ocr` bench v4.2, Redmi Note 11S / Helio G96, 10 European pages, identical pre/post-processing, interleaved reversed rounds) measured NCNN at 1141 ms vs ORT at 1993 ms per page (~1.75×; inference only 677 vs 1283 ms), with identical text within each runtime and CER within ~0.04 pp. IndraOCR ships only ONNX weights. Closing NCNN without a purge left ~273 MB resident; close + purge returned every engine to the baseline.
- **Rejected alternatives:** ORT for Paddle on Android (ADR-07; ~1.75× slower on device); Chimahon's unlicensed `paddle_runtime.zip` / `libpaddle_ocr.so`; the ORT XNNPACK EP (associated with a native ORT crash in bench v4); explicit CPU pinning (slower on device).

### ADR-13: IndraOCR as an Optional Local Engine with User-Accepted RAIL-M Weights
- **Date:** 2026-12-05
- **Decision:** Add IndraOCR (Stage 5G) on desktop and Android by porting the owner's Lookitan `indra.rs` (LineNet detector + "base" recognizer for Latin, Cyrillic and Greek) on the shared ORT environment. Each device downloads the weights (`datalab-to/indra-ocr` @ `bd02167fdf2005a19962cc15188f8496a2c87d3b`) directly, only after the user accepts the modified AI Pubs Open RAIL-M license in the UI; the fork never re-hosts or bundles them.
- **Rationale:** Best Latin accuracy among the open engines in the on-device bench (line-matched CER 0.3–1.6%), one small recognizer for all three European scripts, and owner-authored source.
- **Rejected alternatives:** Re-hosting the weights in fork releases; bundling them in the APK.

### ADR-14: Re-host Verified Runtime Assets in a Fork Prerelease
- **Date:** 2026-12-05
- **Decision:** The upstream Suwayomi JAR and Android JRE download URLs were deleted (HTTP 404). Verified, unmodified copies live in the public, immutable prerelease `arrow-poppa/Manatan` `runtime-assets-v1`. [runtime-assets.env](../../runtime-assets.env) pins their URLs and SHA-256 values; the Makefile downloads with `curl --fail` and `sha256sum --check --strict`, and the Android JRE is repacked from xz to the gzip layout the app expects. Provenance and licenses are in [THIRD_PARTY_RUNTIME.md](THIRD_PARTY_RUNTIME.md).
- **Rationale:** Builds stay reproducible and independent of third-party hosting, and a corrupted or replaced asset fails CI instead of being packaged (the old desktop target silently embedded a 9-byte 404 page as the JAR). Both files keep their own licenses (MPL-2.0 JAR, GPLv2+CE JRE), with source links recorded.
- **Rejected alternatives:** Carving the JAR out of `ghcr.io/kolbyml/manatan:v6.0.66` in every CI run (slow, depends on a third-party registry and a fragile byte offset); building Suwayomi-Server and OpenJDK from source (heavy, no public branch or commit reproduces the shipped JAR (its build was shallow, `r1`, and the exact commit is unknown)).

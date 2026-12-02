# Manatan Fork Roadmap

Canonical L2 integration state for the `arrow-poppa/Manatan` fork (built on the public MIT source).

## Stages

| Stage | Scope | Branch | Base | Status | PR | CI |
|---|---|---|---|---|---|---|
| R | v6 reference survey (research only, no code changes) | — | — | Pending | — | — |
| 0 | Fork foundation (CI baseline, Vitest, bug fixes, Linux x64 artifact, docs) | `feat/fork-foundation` | `master` (`f015092`) | In Progress | — | Pending |
| 1 | Remove membership / Ko-fi nags | `feat/remove-membership-nags` | Stage 0 | Pending | — | — |
| 2 | Per-language settings profiles & device-local secret store | `feat/settings-profiles` | Stage 0 | Pending | — | — |
| 3 | Multilingual word-boundary lookup parser (WebUI + Rust) | `feat/word-boundary-lookup` | Stage 2 | Pending | — | — |
| 4 | BYOK AI explanation in dictionary popup | `feat/ai-explanation` | Stage 3 | Pending | — | — |
| 5A | OCR engine seam & verified model downloader | `feat/ocr-engine-seam` | Stage 3 | Pending | — | — |
| 5B | Desktop local OCR (Paddle via ONNX Runtime) | `feat/ocr-paddle-desktop` | Stage 5A | Pending | — | — |
| 5C | Android Gradle + `cargo-ndk` packaging (side-by-side fork APK) | `feat/android-gradle` | Stage 0 | Pending | — | — |
| 5D | Android local OCR (Paddle via JNI, runtime-downloaded `.so` + models) | `feat/ocr-paddle-android` | Stage 5A + 5C | Pending | — | — |
| 5E | Android local OCR (Google ML Kit v2, all 5 scripts) | `feat/ocr-mlkit-android` | Stage 5C | Pending | — | — |
| 6 | BYOK AI subtitles (HLS extraction + DeepInfra / Groq / OpenRouter / Custom) | `feat/ai-subtitles` | Stage 4 | Pending | — | — |

## Recorded Risks

- **Closed server static library:** Builds download `manatan-server-public` (`libmanatan_server.a` / `manatan_server.lib`) from KolbyML's unpinned `stable` release tag, which carries no open-source license. This fork does not mirror it.
- **Android packaging:** Upstream `kolbyml/cargo-apk2` returns 404; Android builds are deferred until Stage 5C replaces it with Gradle + `cargo-ndk`.
- **Android Paddle runtime binaries (Stage 5D):** Prebuilt `.so` libraries (`libpaddle_ocr.so`, `libomp.so`, `libc++_shared.so`) from `Chimahon/chimahon-local-models` have no declared license and ship no source. They will only be downloaded at runtime and never vendored into this repository or the APK.

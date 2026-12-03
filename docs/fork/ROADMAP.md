# Manatan Fork Roadmap

Canonical L2 integration state for the `arrow-poppa/Manatan` fork (built on the public MIT source).

## Stages

| Stage | Scope | Branch | Base | Status | CI |
|---|---|---|---|---|---|
| R | v6.3.39 reference survey (read-only REA survey; report kept outside repo) | — | — | Done | — |
| 0 | Fork foundation (CI baseline, Vitest, bug fixes, Linux x64 artifact, docs) | `feat/fork-foundation` | `master` (`f015092`) | Done (branch `feat/fork-foundation`, CI green) | Green |
| 1 | Remove membership / Ko-fi nags | `feat/remove-membership-nags` | Stage 0 | Done (branch `feat/remove-membership-nags`, CI green) | Green |
| 2 | Per-language settings profiles & device-local secret store ([ADR-05 known limitations](DECISIONS.md#adr-05-multi-key-profile-data-shape-manatan_profiles_v1--per-profile-keys--mirror)) | `feat/settings-profiles` | Stage 0 | Done (branch `feat/settings-profiles`, CI green) | Green |
| 3 | Multilingual word-boundary lookup parser (WebUI + Rust) | `feat/word-boundary-lookup` | Stage 2 | Pending | — |
| 4 | BYOK AI explanation in dictionary popup | `feat/ai-explanation` | Stage 3 | Pending | — |
| 5A | OCR engine seam & verified model downloader | `feat/ocr-engine-seam` | Stage 3 | Pending | — |
| 5B | Desktop local OCR: shared Paddle engine via ONNX Runtime (`ort`) | `feat/ocr-paddle-desktop` | Stage 5A | Pending | — |
| 5C | Android Gradle + `cargo-ndk` packaging (side-by-side fork APK) | `feat/android-gradle` | Stage 0 | Pending | — |
| 5D | Android local OCR: same Rust Paddle/ONNX engine as 5B, official `libonnxruntime.so` (MIT) packaged via Gradle | `feat/ocr-paddle-android` | Stage 5A + 5B + 5C | Pending | — |
| 5E | Android local OCR: official Google ML Kit v2 (all 5 scripts) | `feat/ocr-mlkit-android` | Stage 5C | Pending | — |
| 5F | Local OCR via ScreenAI reimplementation (`arrow-poppa/screenai_ocr`, MPL-2.0) with per-language CIPD downloads | `feat/ocr-screenai` | Stage 5A | Spike in progress | — |
| 6 | BYOK AI subtitles (HLS extraction + DeepInfra / Groq / OpenRouter / Custom) | `feat/ai-subtitles` | Stage 4 | Pending | — |

## Recorded Risks & Licensing Notes

- **Closed server static library:** Builds download `manatan-server-public` (`libmanatan_server.a` / `manatan_server.lib`) from KolbyML's unpinned `stable` release tag, which carries no open-source license. This fork does not mirror it.
- **Android packaging:** Upstream `kolbyml/cargo-apk2` returns 404; Android builds are deferred until Stage 5C replaces it with Gradle + `cargo-ndk`.
- **Model licensing:** PaddlePaddle ONNX models are Apache-2.0, pinned Hugging Face revisions; third-party model repos are included only with a permissive license.

See also: [ARCHITECTURE.md](ARCHITECTURE.md) and [DECISIONS.md](DECISIONS.md).

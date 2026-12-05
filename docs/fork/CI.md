# Manatan Fork CI Guide

All builds, type-checks, lints, tests, and desktop/Android artifacts run in GitHub Actions—never locally (see [AGENTS.md](../../AGENTS.md)).

## Workflows Overview

| Workflow | Triggers | Path Filters / Concurrency | Role in Fork |
|---|---|---|---|
| [core-rust.yml](../../.github/workflows/core-rust.yml) | `push` (`master`, `feat/**`), `pull_request` (`master`), `workflow_dispatch`, `merge_group` | Paths: `crates/**`, `bin/**`, `Cargo.toml`, `Cargo.lock`, `rust-toolchain.toml`, `Makefile`, `.github/workflows/**`. Concurrency: `cancel-in-progress: true`. | **Required Rust gate:** `format` (nightly rustfmt), `cargo-clippy` (`--deny warnings`), `cargo-sort` (`--grouped --check --workspace`), and `test` (`cargo test --release --workspace`). |
| [webui.yml](../../.github/workflows/webui.yml) | `push` (`master`, `feat/**`), `pull_request` (`master`), `workflow_dispatch` | Paths: `WebUI/**`, `.github/workflows/webui.yml`. Concurrency: `cancel-in-progress: true`. | **Required WebUI gate** (Node `22.12.0` from `WebUI/package.json`): `yarn ci`, `tsc` baseline gate, ESLint baseline gate, Vitest, legacy `node:test` via `tsx`, and `yarn build`. |
| [fork-artifacts.yml](../../.github/workflows/fork-artifacts.yml) | `push` (`feat/**`), `workflow_dispatch` | Concurrency: `cancel-in-progress: true`. | Builds a shared WebUI, the Linux x64 desktop artifact, and two signed arm64 Android flavors. |
| [optional-rust.yml](../../.github/workflows/optional-rust.yml) | `workflow_dispatch` only | — | Non-blocking upstream `cargo-udeps` / `cargo-workspace-lints` checks; manual-only so they never block CI. |
| [cleanup-artifacts.yml](../../.github/workflows/cleanup-artifacts.yml) | `workflow_dispatch` only | — | Manual-only in the fork (see below). |
| [publish.yml](../../.github/workflows/publish.yml) | `workflow_dispatch` only | Concurrency: `cancel-in-progress: true`. | Upstream multi-OS release pipeline (requires upstream secrets; historical Android job still depends on the dead `cargo-apk2` step). Toolchain pinned to `1.100.0`. |
| [jre.yml](../../.github/workflows/jre.yml) | `workflow_call`, `workflow_dispatch` | — | Reusable multi-OS `jlink` JRE builder (called by `publish.yml`). |
| [docker.yml](../../.github/workflows/docker.yml) | `release` (`published`), `workflow_dispatch` | — | Upstream multi-arch Docker image publisher (packs prebuilt release tarballs; does not invoke Cargo). |
| [flatpak-repository.yml](../../.github/workflows/flatpak-repository.yml) | `release` (`published`), `workflow_dispatch` | Concurrency: `cancel-in-progress: false`. | Upstream Flatpak repo builder (packs prebuilt release tarballs; does not invoke rustup/Cargo). |
| [discord-release-announce.yml](../../.github/workflows/discord-release-announce.yml) | `workflow_dispatch` only | — | Upstream Discord release notifier (unused in fork). |

## Android phone builds

The `android` job uses JDK 17, Gradle 8.14.8, AGP 8.13.2, SDK 35, build-tools 35.0.0, NDK 26.1.10909125 and cargo-ndk 4.1.2. Gradle invokes Cargo at NDK API 30 for each release flavor. Both use the shared WebUI artifact. The Android Makefile targets prepare the icon, Suwayomi JAR, Android JRE and WebUI tar. The original upstream JAR and JRE URLs returned HTTP 404 on 2026-12-05, so the runtime assets now come from the fork prerelease `runtime-assets-v1` (see [Runtime assets](#runtime-assets)). The job fails if a download, a SHA-256 check, the JRE layout check or an APK audit fails, and uploads **manatan-fork-android** (two signed APKs and `SHA256SUMS`, retained 14 days).

Both APKs use `com.mangatan.app.fork` and the workflow run number as the version code. Each new run increments it, so a later CI build signed with the same key installs in place with `adb install -r`. CI signs using v1 and v2 or higher, verifies the signature, package, labels, ABI and launcher, and audits the DEX, library and assets. The audit also requires `assets/Suwayomi-Server.jar` to match the pinned SHA-256 and `assets/jre.tgz` to contain `lib/libjli.so` and `lib/server/libjvm.so`. The default signing identity is the committed **public, test-only** `android/fork-debug.keystore` (alias `androiddebugkey`, passwords `android`). Anyone can sign with it. CI uses a private key when all four secrets are configured: `ANDROID_SIGNING_KEY` (base64 keystore), `ANDROID_KEY_STORE_PASSWORD`, `ANDROID_KEY_PASSWORD` and `ANDROID_KEY_ALIAS`. Switching keys requires uninstalling the existing fork, which can remove app data.

Download and extract the Android artifact from a successful Fork Artifacts run within 14 days. In the extracted directory run:

```sh
sha256sum -c SHA256SUMS
adb install -r Manatan-Fork-NativeWebview-arm64.apk
```

Launch **Manatan Fork**. NativeWebview opens the embedded reader. To try the external browser flavor, install `Manatan-Fork-Browser-arm64.apk` the same way. The flavors replace each other and can be installed alongside the official app. Stop the official app before testing because both use the same loopback ports and legacy shared storage locations. For a Stage 3 smoke check, import a spaced-language dictionary, select that language and tap the middle of a known word in the reader with scan resolution set to Auto. Check that the lookup starts at the beginning of the word.

## Runtime assets

The Suwayomi server JAR and the Android JRE are third-party build inputs hosted, unmodified, in the public prerelease [`runtime-assets-v1`](https://github.com/arrow-poppa/Manatan/releases/tag/runtime-assets-v1) (provenance and licenses: [THIRD_PARTY_RUNTIME.md](THIRD_PARTY_RUNTIME.md); rationale: [ADR-14](DECISIONS.md#adr-14-re-host-verified-runtime-assets-in-a-fork-prerelease)). The release is immutable; never edit it.

[runtime-assets.env](../../runtime-assets.env) is the single source of truth: the release base URL, both file names and both SHA-256 values. The Makefile `include`s it, and [sign-verify-android.sh](../../.github/scripts/sign-verify-android.sh) and `fork-artifacts.yml` `source` it, so a hash is never duplicated.

| Make target | Result |
|---|---|
| `download_jar` | `bin/manatan/resources/Suwayomi-Server.jar` for the desktop build (also re-checks the hash when the file already exists). |
| `download_android_jar` | `bin/manatan_android/assets/Suwayomi-Server.jar`. |
| `download_android_jre` | Downloads `jre21-android-arm64.tar.xz`, verifies it, and repacks it deterministically (`tar --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner | gzip -n -9`) as `bin/manatan_android/assets/jre.tgz` with the same root-relative paths. The repacked SHA-256 is printed in the log. The asset is named `.tgz` because the Android Gradle Plugin gunzips every asset ending in `.gz` and drops the suffix (it would otherwise ship `assets/jre.tar`); `build.gradle` stores `.tgz` assets uncompressed, and the audit fails if `assets/jre.tar` or `assets/jre.tar.gz` appears. |
| `download_ios_jar` | `bin/manatan_ios/Manatan/jar/suwayomi-server.jar` from the same pinned JAR (not built or tested in the fork CI). |

Every download uses `curl --fail --location --retry 3` followed by `sha256sum --check --strict`; a failed download or mismatch deletes the file and fails the target. CI never executes the JAR or the JRE.

**Rotating a pin:** publish the new files in a new, immutable release (for example `runtime-assets-v2`), verify them out of band, update the four values in `runtime-assets.env`, and update [THIRD_PARTY_RUNTIME.md](THIRD_PARTY_RUNTIME.md) in the same commit. Do not replace assets inside an existing release.

## WebUI TypeScript & ESLint Baseline Gates

Upstream WebUI built with `vite build` without running `tsc` or enforcing `eslint`, leaving pre-existing diagnostics across untouched files. Instead of silently ignoring checks or doing a massive unrelated cleanup in Stage 0, [webui.yml](../../.github/workflows/webui.yml) enforces **per-file non-regression baseline gates**:

- **TypeScript baseline gate:** [WebUI/tools/scripts/checkTscBaseline.mjs](../../WebUI/tools/scripts/checkTscBaseline.mjs) runs `npx tsc --noEmit -p tsconfig.json --pretty false` and compares per-file error counts against [WebUI/tsc-baseline.json](../../WebUI/tsc-baseline.json) (baseline at Stage 0: **169** errors across **38** files).
- **ESLint baseline gate:** [WebUI/tools/scripts/checkEslintBaseline.mjs](../../WebUI/tools/scripts/checkEslintBaseline.mjs) runs `npx eslint src --ext .ts,.tsx,.js,.jsx --format json` and compares per-file `errors` and `warnings` against [WebUI/eslint-baseline.json](../../WebUI/eslint-baseline.json) (baseline at Stage 0: **11,331** errors and **261** warnings across **155** files).
- **Rules:**
  - Any **new file** must have **0** TypeScript errors and **0** ESLint errors/warnings.
  - Any **existing file** fails CI if its error or warning count exceeds its recorded baseline.
  - **Lowering a baseline (encouraged):** When a stage fixes pre-existing errors in a file (the `tsc` script prints improved files), lower that file's count in `WebUI/tsc-baseline.json` or `WebUI/eslint-baseline.json` (removing the key if it reaches `0`) and update the top-level total in the same commit.
  - **Never raise a baseline** or add new files to either baseline JSON.

## Legacy `node:test` Unit Tests

Seven pre-existing upstream test files use `node:test` with `@/` tsconfig path aliases, TypeScript enums, or extensionless relative TS imports, so neither Vitest nor raw `node --test --experimental-strip-types` can run them directly:

- `WebUI/src/Manatan/utils/frequency.test.ts`
- `WebUI/src/Manatan/utils/pitchAccentExport.test.ts`
- `WebUI/src/Manatan/utils/wordAudio.test.ts`
- `WebUI/src/features/ln/services/discoveredEpubImport.test.ts`
- `WebUI/src/features/ln/utils/progressStatus.test.ts`
- `WebUI/src/features/navigation-bar/DefaultNavBar.util.test.ts`
- `WebUI/src/features/navigation-bar/DesktopSideBar.util.test.ts`

They are explicitly excluded in [WebUI/vitest.config.ts](../../WebUI/vitest.config.ts) (`L16-24`) and executed in [webui.yml](../../.github/workflows/webui.yml) (`L55-64`) via the existing `tsx` devDependency (`npx tsx --test ...`) so they remain covered in CI. All new fork unit tests must use Vitest (`*.test.ts`).

## Artifacts and Retention

- [fork-artifacts.yml](../../.github/workflows/fork-artifacts.yml) uploads:
  - `fork-webui-assets` — staging artifact (`retention-days: 1`).
  - `manatan-linux-amd64` — `manatan-linux-amd64.tar.gz` desktop test binary (`retention-days: 14`).
- [cleanup-artifacts.yml](../../.github/workflows/cleanup-artifacts.yml) is **manual-only** (`workflow_dispatch:`) in the fork for two reasons:
  1. Upstream's file had an empty `schedule:` key, which caused GitHub Actions to emit a 0-second failed workflow-parse run on every push.
  2. Its job deletes artifacts older than 4 hours, which would wipe our 14-day `manatan-linux-amd64` and Android APK test artifacts.

## Rust Toolchain Pin and How to Bump It

The workspace pins Rust `1.100.0` in [rust-toolchain.toml](../../rust-toolchain.toml) (with `clippy` and `rustfmt` components) so `core-rust.yml` and `fork-artifacts.yml` do not break unexpectedly when new Clippy lints ship on `stable`.

When bumping the Rust version, update **all** of these together:
1. [rust-toolchain.toml](../../rust-toolchain.toml) (`channel = "<version>"`).
2. [.github/workflows/publish.yml](../../.github/workflows/publish.yml) — both `dtolnay/rust-toolchain@master` steps (`L175-179` desktop matrix and `L377-381` Android), updating `toolchain: <version>` so cross-compilation `targets:` are installed on the pinned channel rather than floating `stable`.
3. Note: [core-rust.yml](../../.github/workflows/core-rust.yml) (`format` job) uses `+nightly` explicitly for `rustfmt` (`rustfmt.toml` uses unstable options), which overrides `rust-toolchain.toml`.

## Fork GitHub Actions Opt-In

On a newly created GitHub fork, GitHub suppresses workflow registration and execution until the repository owner opens `https://github.com/arrow-poppa/Manatan/actions` in a browser and clicks **"I understand my workflows, go ahead and enable them"** (even when `actions/permissions` reports `"enabled": true`). This one-time opt-in was completed during Stage 0.

## Proprietary Files Policy for Artifacts & Caches

**No third-party proprietary files may ever be stored in GitHub Actions artifacts, workflow caches, repository commits, or CI logs.** In particular:
- Closed third-party binaries or model weights (such as Google CIPD ScreenAI models in Stage 5F or closed Manatan v6 assets) must never be uploaded as artifacts or persisted in `actions/cache`.
- `manatan-server-public` is fetched only during the build as an upstream Cargo dependency and is never mirrored or vendored in this repository (see [NOTICE](../../NOTICE)).

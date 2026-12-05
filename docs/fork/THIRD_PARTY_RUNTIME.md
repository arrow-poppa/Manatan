# Third-Party Runtime Assets

Two third-party binaries are build inputs for the fork's desktop and Android packages. The upstream download URLs used by the original Makefile (`KolbyML/Suwayomi-Server` release `v1.0.23` and `KolbyML/java_assets` release `1`) no longer exist, so verified copies are kept, unmodified, in the public prerelease [`runtime-assets-v1`](https://github.com/arrow-poppa/Manatan/releases/tag/runtime-assets-v1). That release is a build-input store, not an app release, and is immutable. Pins live in [runtime-assets.env](../../runtime-assets.env); see [CI.md](CI.md#runtime-assets) and [ADR-14](DECISIONS.md#adr-14-re-host-verified-runtime-assets-in-a-fork-prerelease).

## Suwayomi-Server-manatan-v6.0.66.jar

- **SHA-256:** `8892f04200b38f42fc918e01149b294608d0fe66f10ece7b1e4fbae468e1630e` (121,424,477 bytes).
- **What it is:** The Suwayomi-Server JAR embedded in the official Manatan v6.0.66 Linux binary: KolbyML's fork of Suwayomi with the Manatan runtime bridge. Its BuildConfig reports `v2.1.1` / `r1` / Preview. Class files target Java 21.
- **Provenance:** Public image `ghcr.io/kolbyml/manatan:v6.0.66`.
  - linux/amd64 manifest `sha256:bc7797a78be3144c2bf500c04161739fcbda93424c21dfd0191623b0aefef67c`.
  - Layer `sha256:c22f5e3ed241fc049b2bf040abb90aae8fc51c9c4f7b8983123bb88e4fe5048c`.
  - File `/app/manatan`, SHA-256 `f4560dc163e0553153e8dac7eb9a079a242bd929e6762b042831f5304bd10ed6`.
  - Embedded ZIP at byte offset 6,832,938, length 121,424,477, extracted byte-for-byte.
- **License:** Mozilla Public License 2.0. Source: <https://github.com/KolbyML/Suwayomi-Server> (fork of <https://github.com/Suwayomi/Suwayomi-Server>). Bundled third-party libraries keep their own licenses, as listed inside the JAR.
- **Used by:** the desktop `download_jar`, Android `download_android_jar` and iOS `download_ios_jar` targets.

## jre21-android-arm64.tar.xz

- **SHA-256:** `8d41ec401ee59f7722df60ed991f81ad146e130452804bfdd8a05d3436f7bbfe` (28,675,516 bytes).
- **What it is:** OpenJDK 21.0.1 runtime for Android arm64 (bionic, NDK r27d, API 21). The archive root is `./` with `bin/ conf/ lib/ release`, including `lib/libjli.so` and `lib/server/libjvm.so`.
- **Provenance:** <https://github.com/AngelAuraMC/angelauramc-openjdk-build/releases/tag/download_jre21> (asset `jre21-android-arm64.tar.xz`, unmodified; its digest matches the one GitHub reports).
- **License:** GNU General Public License v2 with the Classpath Exception (OpenJDK). Source: <https://github.com/openjdk/jdk21u>. Build scripts: <https://github.com/AngelAuraMC/angelauramc-openjdk-build> (fork of <https://github.com/PojavLauncherTeam/android-openjdk-build-multiarch>).
- **Used by:** `download_android_jre`, which verifies the archive and repacks it from xz to `bin/manatan_android/assets/jre.tgz` (gzip, same entry paths, deterministic ordering and metadata) because the Android app unpacks that file name and format (the Android Gradle Plugin gunzips assets ending in `.gz`, so `.tgz` is used). The repacked file is a build output and is not committed.

## Notes

- The fork does not modify or patch either file; the JAR was only extracted byte-for-byte (static analysis, no execution), and CI never executes them.
- The fork's own code stays MIT. Redistributing these files inside an APK or desktop binary carries their licenses (MPL-2.0 and GPLv2+CE); keep the source links above with any distributed build.

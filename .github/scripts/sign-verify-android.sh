#!/usr/bin/env bash
set -euo pipefail

build_tools="$ANDROID_HOME/build-tools/35.0.0"
keystore="android/fork-debug.keystore"
if [[ -n "${ANDROID_SIGNING_KEY:-}${ANDROID_KEY_STORE_PASSWORD:-}${ANDROID_KEY_PASSWORD:-}${ANDROID_KEY_ALIAS:-}" ]]; then
    : "${ANDROID_SIGNING_KEY:?Missing signing key}" "${ANDROID_KEY_STORE_PASSWORD:?Missing store password}"
    : "${ANDROID_KEY_PASSWORD:?Missing key password}" "${ANDROID_KEY_ALIAS:?Missing key alias}"
    keystore=$(mktemp "$RUNNER_TEMP/manatan.XXXXXXXX")
    trap 'rm -f "$keystore"' EXIT
    printf '%s' "$ANDROID_SIGNING_KEY" | base64 --decode > "$keystore"
    unset ANDROID_SIGNING_KEY
else
    export ANDROID_KEY_STORE_PASSWORD=android ANDROID_KEY_PASSWORD=android ANDROID_KEY_ALIAS=androiddebugkey
fi

mkdir -p output
for flavor in nativeWebview browser; do
    src="android/app/build/outputs/apk/$flavor/release/app-$flavor-release-unsigned.apk"
    apk="output/Manatan-Fork-${flavor^}-arm64.apk"
    "$build_tools/apksigner" sign --ks "$keystore" --ks-key-alias "$ANDROID_KEY_ALIAS" \
        --ks-pass env:ANDROID_KEY_STORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
        --v2-signing-enabled true --v4-signing-enabled false --out "$apk" "$src"
    "$build_tools/apksigner" verify --verbose --print-certs "$apk" > "$RUNNER_TEMP/signature"
    cat "$RUNNER_TEMP/signature"
    grep -Fxq 'Verified using v2 scheme (APK Signature Scheme v2): true' "$RUNNER_TEMP/signature"

    "$build_tools/aapt2" dump badging "$apk" > "$RUNNER_TEMP/badging"
    grep -E '^(package:|application-label:|launchable-activity:|native-code:)' "$RUNNER_TEMP/badging"
    grep -Eq "^package: name='com\.mangatan\.app\.fork' versionCode='$GITHUB_RUN_NUMBER' " "$RUNNER_TEMP/badging"
    grep -Fxq "application-label:'Manatan Fork'" "$RUNNER_TEMP/badging"
    grep -Eq "^launchable-activity: name='com\.mangatan\.app\.MangatanActivity'[[:space:]]+label='Manatan Fork'" "$RUNNER_TEMP/badging"
    grep -Eq "^native-code: 'arm64-v8a'[[:space:]]*$" "$RUNNER_TEMP/badging"

    unzip -Z1 "$apk" > "$RUNNER_TEMP/entries"
    for entry in lib/arm64-v8a/libmanatan_android.so classes.dex assets/webui.tar; do
        grep -Fxq "$entry" "$RUNNER_TEMP/entries" || { echo "::error::Missing $entry in $apk"; exit 1; }
    done
    for entry in assets/Suwayomi-Server.jar assets/jre.tar.gz; do
        if ! grep -Fxq "$entry" "$RUNNER_TEMP/entries"; then
            if [[ "${MISSING_RUNTIME_ASSETS_OK:-}" == true ]]; then
                echo "::warning::Missing $entry in $apk"
            else
                echo "::error::Missing $entry in $apk"
                exit 1
            fi
        fi
    done
    stat --printf='%n %s bytes\n' "$apk"
done
(cd output && sha256sum *.apk | tee SHA256SUMS)

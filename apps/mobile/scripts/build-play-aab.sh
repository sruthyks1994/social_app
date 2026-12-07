#!/usr/bin/env bash
# Build a Play Store upload AAB (Windows-friendly path workarounds included).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ANDROID_HOME="${ANDROID_HOME:-$LOCALAPPDATA/Android/Sdk}"
export ANDROID_HOME ANDROID_SDK_ROOT="$ANDROID_HOME"

# Prefer a short GRADLE_USER_HOME on Windows to avoid MAX_PATH (260) failures.
if [[ -z "${GRADLE_USER_HOME:-}" ]]; then
  mkdir -p /c/g
  export GRADLE_USER_HOME="/c/g"
fi

cd "$ROOT"
npx expo prebuild --platform android || true
echo "sdk.dir=${ANDROID_HOME//\\/\\\\}" | sed 's|/|\\\\|g; s|^sdk.dir=C:|sdk.dir=C:|' > android/local.properties
# Write proper local.properties for Windows
printf 'sdk.dir=C\\\\:\\\\Users\\\\SucceedTech\\\\AppData\\\\Local\\\\Android\\\\Sdk\n' > android/local.properties

cd android
./gradlew bundleRelease --no-daemon "$@"

AAB="app/build/outputs/bundle/release/app-release.aab"
if [[ -f "$AAB" ]]; then
  mkdir -p "$ROOT/../../store/play/builds"
  cp "$AAB" "$ROOT/../../store/play/builds/gather-1.0.0.aab"
  echo "Copied → store/play/builds/gather-1.0.0.aab"
  ls -lh "$ROOT/../../store/play/builds/gather-1.0.0.aab"
else
  echo "AAB not found at $AAB" >&2
  exit 1
fi

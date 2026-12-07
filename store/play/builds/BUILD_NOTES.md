# Android AAB build notes (Windows)

Local Play builds on long Windows paths often fail in React Native New Architecture CMake (`ninja: Filename longer than 260 characters`).

## Recommended: EAS cloud (avoids Windows path limits)

```bash
cd apps/mobile
npx eas-cli login
npx eas-cli build --platform android --profile production
```

Download the `.aab` from the Expo dashboard into `store/play/builds/gather-1.0.0.aab`.

## Local build (when it works)

1. Install Android SDK (`ANDROID_HOME`)
2. Keep upload keystore at `apps/mobile/credentials/gather-upload.keystore` (gitignored)
3. Prefer a **short project path** (e.g. `C:\gm`) or enable Windows long paths
4. `newArchEnabled=false` is set for local Windows builds in `android/gradle.properties`
5. Run:

```bash
cd apps/mobile/android
./gradlew bundleRelease -PreactNativeArchitectures=arm64-v8a
```

Artifact: `android/app/build/outputs/bundle/release/app-release.aab`

## Signing

Release signing uses `credentials/gather-upload.keystore`.  
**Back it up offline.** Rotate passwords before production if the machine was shared.

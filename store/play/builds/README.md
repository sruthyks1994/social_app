# Release binaries

After a successful local build, copy artifacts here:

```
apps/mobile/android/app/build/outputs/bundle/release/app-release.aab  →  gather-1.0.0.aab
apps/mobile/android/app/build/outputs/apk/release/app-release.apk     →  gather-1.0.0.apk (optional internal)
```

Upload **only the `.aab`** to Google Play Console (Production / Internal testing).

## Rebuild

```bash
cd apps/mobile
npx expo prebuild --platform android
cd android
./gradlew bundleRelease
```

Or via EAS (after `npx eas-cli login`):

```bash
cd apps/mobile
npm run build:android
```

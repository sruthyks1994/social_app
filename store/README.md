# Gather — Store release pack

Commercial Play Store materials for uploading **Gather** (`com.gather.app`).

```
store/
  play/
    listing/          Title, short & full descriptions, release notes
    legal/            Privacy Policy + Terms (host these publicly)
    compliance/       Data safety, content rating, target audience answers
    graphics/         Feature graphic + high-res icon
    screenshots/      Phone screenshots (min 2 required)
    CHECKLIST.md      Upload day checklist
```

## Quick start (Play Console)

1. Create app → **Gather** → package `com.gather.app`
2. Upload AAB from `apps/mobile` EAS/local build (`*.aab`)
3. Fill **Store listing** from `play/listing/`
4. Upload `play/graphics/feature-graphic.jpg` (crop to **1024×500** if needed)
5. Upload `play/graphics/app-icon-1024.jpg` as high-res icon (**512×512** minimum; resize if asked)
6. Upload phone screenshots from `play/screenshots/` (at least 2)
7. Complete **Data safety** using `play/compliance/data-safety.md`
8. Complete **Content rating** using `play/compliance/content-rating.md`
9. Host `play/legal/privacy-policy.md` at a public HTTPS URL and paste it in Console
10. Submit for review

## Build commands

```bash
cd apps/mobile
npm run build:android          # EAS production AAB (recommended)
npm run build:android:preview  # Internal testing APK/AAB
```

See [apps/mobile/eas.json](../apps/mobile/eas.json).

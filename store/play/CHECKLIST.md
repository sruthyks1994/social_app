# Play Store upload checklist — Gather 1.0.0

## Before you upload

- [ ] Package name matches build: `com.gather.app`
- [ ] Version `1.0.0` / versionCode `1` (bump for every Play upload)
- [ ] Privacy Policy hosted on HTTPS and linked in Console + app
- [ ] Support email works: `support@gather.app`
- [ ] Production API URL set via `EXPO_PUBLIC_API_URL` (not localhost)
- [ ] Google Maps API key set for Android release if using Google tiles
- [ ] Signing key / EAS credentials secured (never commit keystores)
- [ ] Screenshots ≥ 2 phone images uploaded
- [ ] Feature graphic 1024×500 uploaded
- [ ] High-res icon ≥ 512×512 uploaded

## Console sections

- [ ] Store listing (en-IN copy from `listing/en-IN.txt`)
- [ ] Data safety (`compliance/data-safety.md`)
- [ ] Content rating (`compliance/content-rating.md`)
- [ ] Target audience: 18+
- [ ] News app? No
- [ ] COVID / COVID claims? No
- [ ] Ads? No (v1)
- [ ] App access (login required) — provide demo phone + OTP instructions for reviewers
- [ ] Ads declaration / Financial features / Government apps — as applicable: No

## Reviewer demo access

Provide in Play Console **App access**:

1. Phone: `9000000001` (or a seeded reviewer number)
2. OTP: document that non-production returns `devCode`, or provide a fixed reviewer OTP via support
3. Note: India +91 numbers; 18+ birth year required

## After approval

- [ ] Staged rollout 20% → 50% → 100%
- [ ] Monitor crashes / ANRs first 48h
- [ ] Respond to Data safety / policy emails within SLA

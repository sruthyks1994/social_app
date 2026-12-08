# Gather — mobile app (iOS + Android)

React Native + Expo (SDK 58), TypeScript, Expo Router. One codebase for iOS and Android; also runs in a browser for quick previews.

## Run it

Start the Nest API first (`apps/api`: `npm run seed && npm run dev`), then:

```powershell
cd apps/mobile
npm install
# optional: point at your machine / emulator
# $env:EXPO_PUBLIC_API_URL="http://localhost:3000"
npm start          # scan the QR code with Expo Go on your phone
npm run web        # preview in the browser at http://localhost:8081
```

Checks: `npx tsc --noEmit` and `npx expo lint`.

Default API URL: `http://localhost:3000` (iOS/web) or `http://10.0.2.2:3000` (Android emulator). Override with `EXPO_PUBLIC_API_URL` or `expo.extra.apiUrl` in `app.json`.

Sign in with a real OTP from the API. In development the code is returned as `devCode` and shown in a toast (fixed `123456` when `DEV_FIXED_OTP` is set on the API).

## What's inside

| Area | Screens |
|---|---|
| Onboarding | Welcome, phone number, OTP (WhatsApp/SMS seam), profile (18+), interests |
| Discover | Search, categories, nearby plans (live API feed) |
| Map | Opt-in people, vibes, **instant hangout** from a live vibe |
| Activities | Join / request / approve / leave / cancel, **check-in**, **share with trusted**, **SOS** |
| Plans | Going · Hosting · Pending |
| Chats | Conversation list + live messages |
| Profile | Verification (KYC seam), privacy & safety, trusted contact, blocking, reporting |

## Backend wiring

`src/lib/api.ts` talks to Nest `/v1/*` with rotating refresh tokens. `src/store/app-store.ts` maps every screen action to the real API (no local mock seed).

Discover filters hit `GET /activities` server-side. Profile photos upload via `POST /me/photos`. On launch the app checks `GET /app-config` for force-upgrade and registers an Expo push token when permissions allow.

## Privacy rules the UI already follows

- Phone number, exact birthdate and verification documents are never shown — only badges and (optionally) age.
- Distances are bucketed and the exact venue is shown only to approved participants.
- Blocking hides people everywhere; reports are confidential (IT Rules 24h/15d acknowledgement).

## Map

- **Privacy:** "Show me on the map" is off by default. People appear at a ~500 m snapped position.
- **Vibes:** short status for 1–3 hours; **Make a hangout** turns a vibe into an open plan ~45 minutes out.
- **Phones:** `react-native-maps`. **Web:** Leaflet / OSM (dev tiles; production should use a keyed India-friendly provider such as Mappls).

# Gather API

NestJS 12 modular monolith on PostgreSQL + PostGIS, built to the [architecture plan](../../docs/architecture/overview.md).

## Run it

No Docker or Postgres needed — local dev uses an embedded PostgreSQL 19 + PostGIS 3.7 (PGlite) stored in `.data/pglite`.

```bash
npm install
npm run seed      # demo people, plans and chats in Bengaluru (once)
npm run dev       # http://localhost:3000  ·  health: /health  ·  API: /v1/…
```

Sign in with `POST /v1/auth/otp/request { "phone": "9000000000" }` then `POST /v1/auth/otp/verify { "phone": "9000000000", "code": "123456" }`.
Outside production the code is printed to the server log and returned as `devCode`. Demo people are `90000 00001` … `90000 00008`.

`npm run db:reset` wipes the local database and re-seeds. Production-like stack with real Postgres + Valkey: `docker compose up --build` from the repo root.

## Checks

```bash
npm run typecheck && npm run lint && npm run test:all
```

The end-to-end suite (`test/gather.e2e-spec.ts`) runs the whole app on an in-memory database and covers sign-in and session theft detection, 18+ enforcement, no private data in public profiles, location snapping, opt-in map visibility, two-way blocks, the venue reveal, overbooking under concurrent joins, request → approve with notifications, verified-only plans, idempotent messaging, read receipts, DM permissions and live Socket.IO delivery.

## How it's built

| Module | Owns | Notes |
|---|---|---|
| `identity` | `identity.*` | Phone OTP sign-in, rotating refresh tokens with reuse detection, account deletion (30-day grace) and export |
| `profile` | `profile.*` | Your profile, privacy settings, public profiles (`PublicUser` never contains phone, birth year or location) |
| `verification` | `verification.*` | Stores provider verdicts only. Dev simulator; production needs a KYC provider |
| `location` | `discovery.*` | Positions snapped to a ~500 m grid before storage; area names; 1–3 h vibes |
| `activity` | `activity.*` | Feed (PostGIS radius + filters), create, join with row lock + conditional seat count, approvals, cancel |
| `discovery` | — | `GET /v1/map`: opted-in people (bucketed distances) + plan pins |
| `messaging` | `messaging.*` | Conversations, idempotent sends (`clientMsgId`), unread/read receipts, Socket.IO gateway |
| `notifications` | `notifications.*` | In-app inbox, created only from outbox events |
| `safety` | `safety.*` | Two-way blocks applied to every read; confidential reports with IT Rules deadlines |
| `platform` | `platform.*` | DB, migrations, encryption, tokens, auth guard, validation, rate limits, outbox relay, realtime |

- **Data access:** Drizzle `sql` templates (every value is a bind parameter). Modules read other domains only through published views (`identity.ages`, `verification.badges`, `activity.user_stats`) or the owner's service.
- **Migrations:** forward-only SQL in `db/migrations`, applied in order. Embedded databases migrate on boot; real servers run `node dist/platform/db/migrate-cli.js` as a deploy step.
- **Side effects:** written to `platform.outbox` in the same transaction, relayed by the worker (`SKIP LOCKED`, retries, at-least-once, idempotent handlers). Sockets and push fire only after commit.
- **Roles:** `node dist/main` (API + sockets) and `node dist/main --worker` (relay). `ROLE=all` (default) runs both for local dev.
- **Secrets:** phone numbers are AES-256-GCM encrypted with an HMAC blind index; access tokens are ES256 JWTs. Dev keys are generated into `.data/dev-secrets.json`; production refuses to start without them.

## API (all under `/v1`, bearer token unless marked public)

| | |
|---|---|
| Auth | `POST auth/otp/request` (public), `POST auth/otp/verify` (public), `POST auth/refresh` (public), `POST auth/logout` |
| You | `GET me`, `PATCH me`, `PATCH me/privacy`, `PUT me/location`, `PUT/DELETE me/vibe`, `POST me/verifications`, `POST me/export`, `DELETE me` |
| People | `GET users/:id`, `GET/POST/DELETE blocks[/:userId]`, `POST reports` |
| Plans | `GET activities`, `POST activities`, `GET activities/:id`, `POST/DELETE activities/:id/participation`, `POST activities/:id/cancel`, `GET activities/:id/requests`, `POST activities/:id/requests/:userId/approve|decline`, `GET me/activities?status=going|hosting|requested` |
| Map | `GET map?radiusKm=12` |
| Chat | `GET conversations`, `POST conversations/direct`, `GET/POST conversations/:id/messages`, `POST conversations/:id/read` |
| Inbox | `GET notifications`, `POST notifications/read-all`, `POST notifications/:id/read` |
| Socket.IO | connect with `auth: { token }`; events `message.created`, `conversation.read`, `typing`, `notification.created`; emit `typing { conversationId }` |
| Check-in / attendance | `POST activities/:id/check-in`, `POST activities/:id/attendance/:userId` |
| Instant hangout | `POST vibes/instant-plan` |
| Trusted contact / share / SOS | `GET/PUT/DELETE me/trusted-contact`, `POST me/plan-share`, `GET share/:token`, `POST me/sos` |
| Push token | `POST notifications/device-token` |
| KYC webhook | `POST webhooks/verification` |

OTP: `OTP_PROVIDER=console|whatsapp|sms` + TRAI DLT / Twilio env. KYC: `VERIFICATION_PROVIDER=sim|hyperverge|idfy|signzy`.

## Launch ops (wired)

- Photos: `POST /v1/me/photos` (JPEG EXIF strip, local `.data/media` or S3).
- OTP / SOS alerts: live Twilio Messaging when `TWILIO_*` is set; Expo Push when `EXPO_ACCESS_TOKEN` is set.
- KYC: HyperVerge / IDfy / Signzy adapters via `VERIFICATION_PROVIDER` + partner env keys.
- Redis: Socket.IO adapter, OTP rate limits, presence heartbeats when `REDIS_URL` is set.
- Worker jobs: plan reminders (~1h before) + 30-day account purge (`ROLE=worker` or `all`).
- Admin triage: `GET/POST /v1/admin/reports*` with `x-admin-key: $ADMIN_API_KEY`.
- Mobile force-upgrade: `GET /v1/app-config`.
- OpenAPI sketch: [`openapi.json`](./openapi.json).

## Still later

- Groups; full admin SSO UI; monthly message partition maintenance; generated OpenAPI client package.

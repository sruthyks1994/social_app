# Architecture Plan — Social Discovery & Activity Platform

## Context

Greenfield project. We need an architecture for a social discovery/activity platform with web, Android and iOS clients over one backend, designed to launch cheaply and grow to large scale without a rewrite. The initial proposal was Next.js / Expo / NestJS / PostgreSQL+PostGIS / Redis / Socket.IO / BullMQ / AWS ECS Fargate with one shared database; this document is an independent evaluation of it and the resulting plan.

**Assumptions (several sizing numbers depend on them):**
- Small team at start (3–8 engineers), TypeScript-heavy skill set.
- Launch target: tens of thousands of users; growth target: 1M+ MAU, ~50k+ concurrent sockets.
- India-first launch (`ap-south-1` Mumbai), DPDP Act 2023 obligations apply.
- 18+ platform with in-person meetups → safety and location privacy are first-class requirements, not add-ons.

---

## 1. Verdict on the initial proposal (summary)

| Area | Proposal | Verdict | Change |
|---|---|---|---|
| Database | One shared PostgreSQL + PostGIS | **Agree**, with structure | One cluster, **one database, schema-per-domain**, strict ownership rules so messaging can be split later without a rewrite |
| Backend | NestJS | **Agree** — as a **modular monolith** deployed as **3 ECS services from one image** (api / realtime / worker) | Not one undifferentiated service; not microservices |
| Web | Next.js | **Agree**, conditionally | Justified by SEO/link previews for public activity pages. Next.js server must be a pure API client — **never** touches the DB |
| Mobile | React Native + Expo | **Agree** | Monorepo sharing contracts/validation with web + backend |
| Cache | Redis | **Agree** → **ElastiCache for Valkey** (Redis-compatible, ~20% cheaper) | Separate cache and queue concerns (eviction policy conflict) |
| Real-time | Socket.IO | **Agree** at launch | Postgres is the source of truth; sockets are delivery only. Re-evaluate managed (AppSync Events / Ably) at very high connection counts |
| Jobs | BullMQ | **Agree**, but **not alone** | Add **transactional outbox** in Postgres so a Redis loss never loses events. SQS can't do long delayed jobs (15-min cap) which activity reminders need |
| Infra | AWS ECS Fargate | **Agree** | No Kubernetes. IaC with **AWS CDK (TypeScript)** |
| Missing | — | **Add** | ORM choice (Drizzle), auth design, verification via 3rd-party provider (we store results only), media pipeline (EXIF/GPS stripping), location-privacy (anti-trilateration), API versioning for mobile, push provider, SMS fraud protection |

### 1.1 Where this plan disagrees with the proposal or sees a better option

1. **Three clients at once is the biggest risk, not the database.** Web + iOS + Android built in parallel by a small team roughly doubles the front-end work. Options: (a) Next.js web + Expo mobile (proposal); (b) **Expo Router for all three** (React Native Web + static rendering for public pages) — one UI codebase, weaker web UX/SEO; (c) mobile-first, web limited to public activity pages + account settings at launch.
2. **Next.js is only worth it if SEO/link previews matter.** Otherwise it adds a fourth runtime (SSR server) for little gain; a Vite SPA on S3/CloudFront is cheaper and simpler.
3. **Chat is ~30–40% of MVP effort** (delivery, read state, media, moderation, push, offline sync). Building it on Socket.IO is right long-term, but buying (Stream/Sendbird) for MVP is a legitimate shortcut — at the cost of per-MAU fees, data leaving our infra, and a later migration.
4. **BullMQ alone can lose jobs** if Redis fails or evicts. Outbox in Postgres is required, not optional.
5. **One Redis for cache and queue is a trap:** cache wants eviction, queue must never evict.
6. **"Shared DB" isn't the risk; shared tables are.** Without schema ownership and no-FK rules for messaging, the DB becomes unsplittable within ~2 years.
7. **Read replicas probably won't be the first bottleneck.** More likely: connection count (many Fargate tasks × pool size), N+1 queries, and chat write volume. Plan for those first.
8. **Missing from the proposal entirely:** location privacy (trilateration attacks on "distance" features), EXIF/GPS in uploaded photos, SMS-OTP pumping fraud, verification data handled by a provider so we never store IDs/selfies, mobile API versioning/force-upgrade. For an in-person meetup product these are launch blockers.
9. **Auth build vs buy is a real decision:** in-house gives control and low cost at scale but is security-critical code; Cognito is cheaper liability with worse UX.

### 1.2 Confirmed decisions
- **Web:** Next.js (SSR for public activity pages) + Expo for iOS/Android.
- **Chat:** built in-house on Socket.IO.
- **Auth:** in-house NestJS identity module (argon2id, JWT + rotating refresh, Apple/Google, OTP).
- **Market:** India-first → AWS `ap-south-1` (Mumbai), DR copies to `ap-south-2` (Hyderabad) to keep data in India; DPDP Act 2023 obligations (consent records, data-principal rights: access/correction/erasure, breach notification; parental-consent requirements avoided by enforcing 18+).

### 1.3 Further risks (India-specific and self-critique)

**India-specific risks**
1. **IT Rules 2021 (intermediary obligations)** apply to a user-generated social platform: grievance officer, complaint acknowledgement in 24h and resolution in 15 days, takedown of certain content within 24–36h, and if we cross 5M users, the "significant social media intermediary" duties (chief compliance officer, monthly compliance reports, and possibly first-originator traceability for messaging). → Moderation/report tooling must track SLAs from day one; messaging design must not make traceability impossible to add later.
2. **Aadhaar must not be stored or used directly.** Only licensed KYC user agencies may do Aadhaar eKYC. → ID verification via an Indian provider (HyperVerge / IDfy / Signzy) using DigiLocker or document + liveness; we store result + reference only.
3. **SMS OTP requires TRAI DLT registration** (entity + sender ID + templates), which takes weeks to get approved. → Start registration in Phase 1. Consider **WhatsApp OTP** (cheaper and widely used in India) with SMS as fallback.
4. **Aggressive Android battery management** (Xiaomi/Oppo/Vivo/Realme) kills background sockets and delays push. → Treat sockets as foreground-only; use FCM high-priority messages; make the in-app inbox + REST sync the source of truth; never rely on push for anything critical.
5. **Low-end devices and costly or patchy data:** Hermes, lean app bundle, AVIF/WebP images in several sizes, aggressive client caching, offline-tolerant UI, small API payloads.
6. **Third parties send data abroad** (Sentry, Expo Push, Twilio, verification vendor). DPDP permits this outside restricted countries, but we must minimize PII sent (Sentry PII scrubbing, no message bodies in push payloads) and list them in the privacy notice.
7. **Maps/Places cost:** Google Places autocomplete gets expensive at scale; evaluate Mappls (MapmyIndia) or OSM-based geocoding; maps must display India's official boundaries.
8. **Search in Indian languages:** Postgres FTS has no Hindi/Tamil/etc. stemmers → use `simple` config + `pg_trgm`; OpenSearch with ICU analyzers later.

**Self-critique of this plan**
9. **Row-Level Security at launch is probably overkill.** It adds pooling and debugging complexity. Launch with app-level policies + serializer allow-lists + field encryption + DTO leak tests; add RLS only on `verification`/`identity.private_attributes` if an audit requires it.
10. **A realistic MVP is 3–5 months with 4–6 engineers** for three clients + in-house chat + in-house auth + verification. Scope cuts should be explicit (e.g. groups after MVP).
11. **Trust & safety is operations, not just code:** human moderators, review queues, escalation to police for in-person safety incidents, and safety features in the data model (share-my-plan with a trusted contact, SOS, meet-in-public venue hints). Budget for it.
12. **Cold start/density is the product's real scaling problem:** launch city by city. One region + one DB is more than enough until density exists, which is another reason not to over-build infrastructure.

---

## 2. Recommended overall architecture

```
                         ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
                         │  Web (Next)  │   │ Android (RN) │   │   iOS (RN)   │
                         └──────┬───────┘   └──────┬───────┘   └──────┬───────┘
                                │  HTTPS REST (OpenAPI typed client)  │  WSS (Socket.IO)
                                ▼                  ▼                  ▼
                 ┌────────────────────────── CloudFront + AWS WAF ──────────────────────────┐
                 │  static assets / images (S3 origin, OAC)  │  api.* / rt.* / www.*        │
                 └───────────────┬───────────────────────────┴──────────────┬───────────────┘
                                 ▼                                          ▼
                    ┌─────────── Application Load Balancer (multi-AZ) ───────────┐
                    │   host: www  →  web     host: api → api   host: rt → realtime│
                    └──────┬───────────────────────┬────────────────────┬────────┘
       Private subnets     ▼                       ▼                    ▼
   ┌──────────────────────────────────────────────────────────────────────────────────┐
   │ ECS Fargate (same NestJS image, different entrypoints; web is separate image)    │
   │  ┌──────────┐   ┌────────────────────┐  ┌─────────────────────┐  ┌────────────┐ │
   │  │ web SSR  │   │ api (stateless)    │  │ realtime (Socket.IO)│  │ worker     │ │
   │  │ 2..N     │   │ 2..N  REST         │  │ 2..N  WS gateway    │  │ 1..N BullMQ│ │
   │  └────┬─────┘   └──┬─────────┬───────┘  └────┬─────────┬──────┘  └─┬────┬─────┘ │
   │       │ calls api  │         │               │         │           │    │       │
   └───────┼────────────┼─────────┼───────────────┼─────────┼───────────┼────┼───────┘
           └──► api     ▼         ▼               ▼         ▼           ▼    ▼
              ┌──────────────────────────┐   ┌───────────────────────────────────┐
              │ RDS PostgreSQL (PostGIS) │   │ ElastiCache Valkey                │
              │ Multi-AZ primary         │   │  • cache/rate-limit/presence/pubsub│
              │ (+ read replica later)   │   │  • queue (noeviction) — split later│
              └──────────────────────────┘   └───────────────────────────────────┘
                     │ outbox table ──► worker relays to BullMQ
   External: S3 (media, private) · SES (email) · OTP provider (SMS/WhatsApp, DLT) · FCM/APNs (push)
             Verification provider (HyperVerge/IDfy/Signzy) · Rekognition (liveness, moderation)
```

Key principles:
1. **Clients only talk to the API/realtime gateway.** No client (including Next.js server code) has DB credentials.
2. **Postgres is the single source of truth.** Redis holds only reconstructible or ephemeral state (cache, presence, typing, rate-limit counters, job queue backed by outbox).
3. **One codebase, three runtime roles** so the parts with different scaling profiles (HTTP, long-lived sockets, background jobs) scale independently without microservices.

---

## 3. Client communication flows

**Shared monorepo** (pnpm + Turborepo):
```
apps/web        Next.js (App Router)
apps/mobile     Expo (React Native), single app for iOS + Android
apps/api        NestJS (entrypoints: main.api.ts, main.realtime.ts, main.worker.ts)
apps/admin      Internal admin UI (separate deploy, SSO-only)  — Phase 3
packages/contracts   zod schemas + generated OpenAPI client (single source for request/response types)
packages/domain      pure TS: enums, validation rules, formatting (no I/O)
infra/               AWS CDK app
```

**Flow A — REST request (all clients):** client → CloudFront/WAF → ALB → `api` → auth guard (JWT verify, no DB hit) → policy check (authorization + privacy + block filter) → service → Postgres/Redis → response DTO serialized through an **allow-list serializer** (private fields cannot leak by accident).

**Flow B — Web SSR:** browser → `web` (Next.js) → calls `api` over internal ALB with the user's token (or anonymously for public pages) → renders. Public activity pages are cacheable at CloudFront (short TTL) for SEO + share previews.

**Flow C — Real-time:** client opens WSS to `rt.*` with access token → `realtime` validates JWT → joins `user:{id}` room automatically; joins `conversation:{id}` only after membership check → receives events. Writes (send message) go through **REST** (or socket emit with ack that calls the same service) — one write path.

**Flow D — Push:** offline recipient → outbox event → worker → FCM/APNs (Expo Push at launch behind an interface).

**Auth tokens:** access token = short-lived JWT (10–15 min, asymmetric ES256, verified locally); refresh token = opaque, rotating, hashed in DB, bound to device session, reuse detection revokes the session family. Web stores refresh token in `HttpOnly; Secure; SameSite` cookie; mobile in Keychain/Keystore (`expo-secure-store`).

**API versioning:** mobile apps linger for months. URL-versioned `/v1`, additive-only changes, expand/contract for breaking changes, `GET /v1/app-config` returns `minSupportedVersion` to force-upgrade very old builds. Expo EAS Update for OTA JS fixes within a native runtime version.

---

## 4. Backend module structure (NestJS modular monolith)

**Decision: modular monolith.** Why: one team, one deploy, in-process calls, real ACID transactions across domains, no distributed-systems tax. The risk of monoliths (entanglement) is handled by **enforced boundaries**, not by network hops.

| Module | Owns schema | Notes / future independence |
|---|---|---|
| `identity` | `identity` | Accounts, credentials, social login (Apple required on iOS if any social login; Google), sessions, devices, phone. Stays in core. |
| `verification` | `verification` | Phone OTP, ID + photo verification via provider; stores **results only**. Small, stays in core; provider webhooks. |
| `profile` | `profile` | Profiles, photos, interests, privacy settings. Core. |
| `discovery` | `discovery` (location) + reads others | Geo search, feeds, recommendations. **Candidate #2 for independent scaling** (read-heavy, CPU-heavy, cacheable, could move to OpenSearch). |
| `activity` | `activity` | Activities/events, participation, attendance, history. Core. |
| `groups` | `groups` | Groups and memberships. Core. |
| `messaging` | `messaging` | Conversations, messages, read state. **Candidate #1 for extraction** (highest write volume, append-only, distinct access pattern, realtime coupling). |
| `notifications` | `notifications` | In-app inbox, push, email, preferences. Already runs mostly in `worker`. Candidate #3. |
| `safety` | `safety` | Blocks, reports, moderation actions, automated content checks, grievance SLA tracking. Core — **blocks must be enforced synchronously everywhere**, so keep close. |
| `admin` | `admin` | Admin users (separate from app users), audit log, back-office APIs. Separate *deployment* (internal-only ALB, SSO) in Phase 3, same codebase. |
| `platform` (shared kernel) | `platform` | Outbox, idempotency keys, rate limiting, config, logging, tracing. |

**Boundary rules (enforced in CI with `dependency-cruiser`):**
- A module may only import another module's `public` API (an exported service interface), never its repositories/entities.
- A module only writes to its own schema. Cross-module reads go through the owning module's service, or a read-only SQL **view** that the owner publishes.
- Cross-module side effects go through **domain events** (in-process event bus for sync reactions inside the same transaction; outbox for async).
- `messaging` and `notifications` reference users/activities/groups **by ID without foreign keys** so they can be split into another database later with no schema surgery. Other modules may FK to `identity.users`.

**Runtime roles (same image):**
- `api`: HTTP controllers of all modules. Stateless.
- `realtime`: Socket.IO gateway + minimal read paths (membership checks). Holds connections; scaled by connection count.
- `worker`: BullMQ processors + outbox relay + schedulers. Scaled by queue depth.

**ORM/data access: Drizzle ORM** (+ raw SQL where needed) — SQL-first, typed, good PostGIS/geometry handling, plain SQL migrations reviewable in PRs. Alternatives: Prisma (weak PostGIS support, forces raw queries for the core geo feature, heavier runtime); TypeORM (maintenance and typing issues); Kysely (excellent, viable alternative — pure query builder). Reconsider if the team strongly prefers Prisma and geo queries stay small.

---

## 5. Database architecture

### 5.1 Decision

**Recommended: one Amazon RDS for PostgreSQL (17+, 18 if available on RDS at build time) Multi-AZ instance, one database, one schema per domain, PostGIS enabled.**

| Option | Pros | Cons | Fit now |
|---|---|---|---|
| **One shared Postgres, schema-per-domain** | ACID across domains (join activity + create chat membership + notify in one tx); one backup/HA story; simplest ops; cheapest; joins for privacy/block filtering are trivial | Single write node is the eventual ceiling; noisy-neighbour risk (chat writes vs geo reads); needs discipline to stay splittable | **Best** |
| Multiple databases (by domain) from day 1 | Isolation of load and failure | Lose cross-domain transactions → sagas/outbox everywhere; 3–5× HA cost; block/privacy filtering becomes cross-DB joins in app code | Premature |
| Database-per-service (microservices) | Independent deploy/scale per team | Requires microservices, distributed tracing, contract versioning, eventual consistency everywhere; needs many teams to pay off | No |
| Postgres + specialized stores (DynamoDB/Scylla for messages, OpenSearch for discovery) | Each workload on ideal engine | More systems, sync pipelines, ops burden | Phase 5, only on measured triggers |

**Why schemas, not just tables:** cheap to do now, makes ownership visible, enables per-schema grants (e.g. analytics role can't read `identity`/`verification`), and makes later extraction a `pg_dump -n messaging` + cutover rather than archaeology.

**Aurora vs RDS:** start on **RDS PostgreSQL** (cheaper at small sizes, predictable). Move to **Aurora PostgreSQL** at Phase 4 when we need >2 replicas with low lag, fast failover (<30s), storage auto-growth, or Global Database for cross-region DR. Migration is a supported snapshot/replica path.

### 5.2 Transactions and consistency

- **Strong consistency inside a request:** invariant-bearing operations run in one DB transaction. Examples:
  - Join activity with capacity: `UPDATE activity.activities SET participant_count = participant_count + 1 WHERE id=$1 AND participant_count < capacity AND status='published' RETURNING …` then insert participant row — no overbooking under concurrency, no long locks.
  - Approve participant ⇒ add to activity conversation membership ⇒ write outbox event — one transaction.
- **Side effects are async and at-least-once:** push, email, cache invalidation, search indexing, analytics → **transactional outbox** row written in the same transaction → worker relays to BullMQ → consumers are **idempotent** (dedupe keys).
- **Client idempotency:** mutating endpoints accept `Idempotency-Key`; messages carry `client_msg_id` (unique per sender) so retries never duplicate.
- **Read-your-writes:** after read replicas exist, requests from a user who wrote in the last N seconds (or any request touching their own data) read from primary; replicas serve discovery/feeds/public pages that tolerate ~1s lag.
- No 2PC, no sagas until a database is actually split.

### 5.3 Bottleneck risks of a single database (and mitigations)

| Risk | Mitigation (in order) |
|---|---|
| Connection exhaustion as tasks scale | Small per-task pools, connection budget math, then PgBouncer/RDS Proxy |
| Message writes dominate WAL/IO | Monthly partitioning, lean rows, batch read-receipts in Redis → flush; then split messaging DB |
| Geo/discovery reads compete with writes | Read replicas, Redis result caching per geo-cell, then OpenSearch |
| Vacuum/bloat on hot tables (counters, read state) | Tune autovacuum per table, keep counters in dedicated narrow tables, fillfactor for HOT updates |
| Long-running analytics queries | **Never on primary**; export to S3 + Athena / Redshift Serverless |
| Single writer ceiling | Vertical scale (r7g/r8g up to very large), then split messaging, then notifications |

### 5.4 When database separation becomes necessary (measurable triggers)

Split **messaging** into its own Postgres cluster when **any two** hold after optimization:
- Writer CPU > 65% sustained at peak or write IOPS near instance ceiling, with messaging > ~40% of writes.
- `messaging` data > ~1–2 TB or partition maintenance impacts other workloads.
- Replica lag > 1s at peak caused by message write volume.
- Chat incidents degrade non-chat features (or vice versa).

Then **notifications** (high-volume, low-value, TTL data). Discovery moves to **OpenSearch** when geo+text+ranking queries p95 > ~150ms at peak after indexing/caching. Analytics goes to a warehouse as soon as non-trivial reporting is needed (Phase 3–4).

---

## 6. Initial schema design (high level)

Conventions: IDs are **UUIDv7** (time-ordered → good index locality, non-enumerable); `timestamptz` everywhere; soft-delete `deleted_at` where needed; enums as Postgres enums or check constraints; every FK and every filter column indexed.

### `identity` (private — never exposed directly)
- `users` (id, status[active|suspended|banned|deleted], created_at, deleted_at) — the universal user id.
- `credentials` (user_id PK, password_hash argon2id, updated_at).
- `auth_identities` (id, user_id, provider[apple|google|email], provider_subject, UNIQUE(provider, provider_subject)).
- `emails` (user_id, email_encrypted, email_hmac UNIQUE, verified_at).
- `phone_numbers` (user_id PK, phone_encrypted, phone_hmac UNIQUE, verified_at) — **E.164 encrypted with KMS envelope key; HMAC blind index for lookup/uniqueness.**
- `private_attributes` (user_id PK, birthdate_encrypted, birth_year smallint) — exact DOB encrypted; only `age` / age band derived for APIs; birth_year allows age filtering without decrypting.
- `sessions` (id, user_id, device_id, refresh_token_hash, family_id, created_at, last_used_at, expires_at, revoked_at, ip_hash, user_agent).
- `devices` (id, user_id, platform, push_token, app_version, last_seen_at).

### `verification` (private, minimum data)
- `verification_records` (id, user_id, type[phone|identity|photo], status[pending|verified|failed|expired|revoked], provider, provider_reference, level, verified_at, expires_at, failure_code, created_at).
- **No document images, document numbers (incl. Aadhaar), selfies, or face templates stored by us.** The provider retains documents under its own retention policy; we keep the reference id for audits/appeals. Liveness selfies are compared to the primary profile photo and deleted immediately; we store only the boolean outcome + confidence bucket.
- Public APIs expose only **badges**: `isPhoneVerified`, `isPhotoVerified`, `isIdVerified`.

### `profile`
- `profiles` (user_id PK, display_name, bio, gender (optional, self-described), pronouns, city_id, created_at, updated_at).
- `profile_photos` (id, user_id, storage_key, position, moderation_status[pending|approved|rejected], is_primary, width, height).
- `privacy_settings` (user_id PK, profile_visibility[public|members|connections|hidden], discoverable bool, show_age bool, show_distance bool, location_precision[city|approximate], who_can_message[everyone|verified|connections|nobody], show_activity_history[public|connections|private]).
- `interests` (id, slug, category, name) — curated catalog.
- `user_interests` (user_id, interest_id, PK both).
- `connections` (user_a, user_b, status, created_at) — optional follow/friend graph if product needs it.

### `discovery`
- `user_locations` (user_id PK, geog geography(Point,4326) **snapped to a grid (~500m–1km) before storage**, h3_cell bigint, city_id, updated_at) — exact device coordinates are never persisted for users.
- GiST index on `geog`; B-tree on `h3_cell`.
- `cities` / `places` (reference data).

### `activity`
- `activities` (id, host_user_id, group_id NULL, format[one_on_one|group], category_id, title, description, starts_at, ends_at, timezone, location_exact geography NULL, location_approx geography, venue_name, location_reveal[public|after_approval], capacity, participant_count, join_policy[open|approval|invite_only], visibility[public|group|invite_only], min_age, verified_only bool, status[draft|published|cancelled|completed], search_tsv tsvector, created_at).
  - Indexes: GiST(`location_approx`), btree(`status, starts_at`), GIN(`search_tsv`), btree(`host_user_id, starts_at`), btree(`group_id`). Discovery queries use `location_approx`; exact location only returned to approved participants.
- `activity_participants` (activity_id, user_id, role[host|cohost|participant], status[requested|approved|declined|waitlisted|left|removed], requested_at, decided_at, PK(activity_id,user_id)); index (user_id, status) for "my activities".
- `activity_invites` (id, activity_id, inviter_id, invitee_id, status, expires_at).
- `attendance` (activity_id, user_id, checked_in_at, method[qr|host|geo], outcome[attended|no_show]) — feeds activity history and reliability signals.
- `activity_feedback` (activity_id, from_user, to_user NULL, rating, safety_flag) — private, used for trust & safety.

### `groups`
- `groups` (id, owner_id, name, description, visibility[public|private|secret], join_policy, member_count, created_at).
- `group_members` (group_id, user_id, role[owner|admin|member], status[pending|active|banned], joined_at, PK both).

### `messaging` (no FKs outside schema; partitioned)
- `conversations` (id, type[direct|group|activity], context_id NULL (activity/group id), created_at, last_message_at, last_message_id).
- `direct_pairs` (user_low, user_high, conversation_id, PK(user_low,user_high)) — guarantees one DM thread per pair.
- `conversation_members` (conversation_id, user_id, role, joined_at, left_at, last_read_message_id, muted_until, PK both); index (user_id, last_message_at) via denormalized column for inbox sorting.
- `messages` (id UUIDv7, conversation_id, sender_id, client_msg_id, type[text|image|system], body, attachment_key, created_at, edited_at, deleted_at) — **range-partitioned monthly on created_at** (pg_partman); index (conversation_id, id DESC); UNIQUE(sender_id, client_msg_id, created_at-partition).
- Read receipts/typing/presence: Redis only; `last_read_message_id` flushed to DB in batches.

### `notifications`
- `notifications` (id, user_id, type, actor_id, entity_type, entity_id, payload jsonb (no PII), read_at, created_at) — partitioned monthly, retention 90 days.
- `notification_preferences` (user_id, channel[push|email|in_app], type, enabled).

### `safety`
- `blocks` (blocker_id, blocked_id, created_at, PK both, index on blocked_id) — enforced bidirectionally in discovery, profiles, messaging, activity joins.
- `reports` (id, reporter_id, subject_type[user|activity|message|group|photo], subject_id, reason, details, evidence_snapshot jsonb, status[open|triaged|actioned|dismissed], assigned_admin_id, acknowledged_at, resolve_by, created_at) — SLA fields for IT Rules grievance timelines.
- `moderation_actions` (id, target_user_id, action[warn|content_removed|suspend|ban|shadow_limit], reason_code, notes, admin_id, starts_at, expires_at).
- `content_checks` (id, entity_type, entity_id, provider, labels, decision, created_at).

### `admin`
- `admin_users` (separate identity, SSO-federated, role[support|moderator|admin|superadmin]).
- `audit_log` (append-only; who/what/when/before/after; access to any private field is logged).

### `platform`
- `outbox_events` (id, aggregate_type, aggregate_id, event_type, payload, created_at, published_at) — index on unpublished.
- `idempotency_keys` (key, user_id, request_hash, response, expires_at).

**Activity history** = query over `activity_participants` + `attendance` (+ materialized per-user stats table `activity.user_activity_stats` updated by events), visibility gated by `privacy_settings.show_activity_history`.

---

## 7. Database scaling strategy

| Stage | Action | Trigger |
|---|---|---|
| Launch | RDS Multi-AZ, Graviton (t4g.medium → m7g/r7g.large), gp3 storage, PostGIS, pg_stat_statements, Database Insights, correct indexes, cursor pagination (no OFFSET), partitioned messages/notifications | — |
| Early growth | Query optimization from pg_stat_statements top-N; Redis caching of hot reads (profiles, activity cards, geo-cell results) | p95 query > 50ms on hot paths |
| | Vertical scale writer | CPU > 60% sustained |
| | **Connection pooling**: PgBouncer (transaction mode) or RDS Proxy | tasks × pool size > 60% of `max_connections` |
| | **Read replica(s)**, route discovery/feeds/public pages there | reads > ~70% of load and writer CPU high |
| Large | Aurora PostgreSQL with auto-scaling readers; split messaging cluster; OpenSearch for discovery/search; warehouse for analytics | triggers in §5.4 |
| Very large | Shard messaging by conversation_id (Citus or app-level) or move to DynamoDB/ScyllaDB | single messaging cluster write ceiling |

**PostGIS specifics:**
- Use `geography` + `ST_DWithin(location_approx, :point, :radius)` with GiST — index-assisted. Never `ST_Distance(...) < r` in WHERE (not index-assisted).
- Combine with time window `starts_at BETWEEN now() AND now()+interval` and `status='published'`; use `btree_gist` composite index (status/category + location) if the planner needs it — validated with EXPLAIN on realistic data.
- Precompute **H3 cell** per activity/user (resolution ~7–8). Cache "published activities in cell X for next 7 days" in Redis (30–60s TTL); per-user filtering (blocks, age, verified_only, privacy) applied after cache fetch. This turns hot city-center searches into cache hits.
- **Anti-trilateration:** user locations snapped before storage, distances returned rounded to buckets ("< 2 km", "~5 km"), no distance shown when `show_distance=false`, minimum radius enforced, and rate limits on discovery queries per user.

---

## 8. Auto-scaling strategy

| Service | Min (prod) | Scale signal | Notes |
|---|---|---|---|
| `api` | 2 tasks (2 AZs) | Target tracking: CPU 55–60% **and** ALB RequestCountPerTarget | Stateless; fast scale-out (cooldown 60s), slow scale-in (300s) |
| `realtime` | 2 tasks | Custom metric: active connections per task (target from load test, e.g. ~8–10k per 1 vCPU/2 GB) + memory 70% | Graceful drain on scale-in/deploy: emit `reconnect` hint, clients reconnect with jittered backoff to avoid storms |
| `worker` | 1 (2 in Phase 3) | Custom metric: BullMQ waiting jobs / oldest-job age | Separate queues per priority (critical: messages/push; normal; bulk) |
| `web` | 2 | CPU + request count | CloudFront caches public pages/assets |
| Postgres | — | Manual vertical scaling; replicas added on triggers; Aurora reader auto-scaling in Phase 4 | DB is not elastic — capacity planning + load tests |
| Valkey | — | Manual node size; cluster mode (sharding) in Phase 4 | |

Additional: **Fargate Spot** for worker tasks (interruptible-safe because jobs retry); Compute Savings Plans once baseline is stable (~20–50% savings); scheduled scaling for predictable evening/weekend peaks.

---

## 9. Real-time messaging architecture

```
Sender ──REST POST /v1/conversations/:id/messages {client_msg_id, body}──► api
   api: authZ (member? blocked? who_can_message? rate limit?) → content check (sync, fast)
        BEGIN; INSERT message; UPDATE conversation.last_message_*; INSERT outbox; COMMIT
        → PUBLISH Redis (sharded pub/sub) "conv:{id}" → 201 {message}
realtime nodes (Socket.IO + Redis adapter) ──► emit to room conversation:{id} (online members, all devices)
worker: outbox → for members not online / not in conversation → push (FCM/APNs), unread counters
Receiver on reconnect: GET /v1/conversations/:id/messages?after={lastSeenId}  (Postgres = truth)
```

- **Socket.IO** with `@socket.io/redis-adapter` (sharded pub/sub, Redis 7+/Valkey). Mobile forces WebSocket transport (no long-polling) → no sticky-session dependency; ALB stickiness enabled only for web long-polling fallback.
- **Delivery guarantee:** at-least-once to the device, deduped by message id; ordering per conversation by UUIDv7/server timestamp. Sockets are an optimization; **sync-on-reconnect via REST is the correctness mechanism.** Sockets are treated as foreground-only on Android.
- **Ephemeral state in Redis only:** presence (`SET user:{id}:online EX 60` heartbeats), typing indicators (pub/sub, no storage), unread counters (Redis hash, rebuilt from DB if lost).
- **Blocks/privacy:** checked on send and on room join; a block event forcibly removes sockets from shared rooms.
- **Media in chat:** presigned S3 upload → moderation → message references `attachment_key`; served via CloudFront signed URLs (members only).
- **Alternatives considered:** API Gateway WebSockets (2h connection cap, connection-ID bookkeeping in DynamoDB, Lambda glue); **AWS AppSync Events** (managed pub/sub, low per-op cost, auth via Lambda authorizer) — strongest managed alternative; Ably/Pusher/Stream (fastest to build, expensive per connection/message at scale, data leaves AWS). **Reconsider** at > ~200k concurrent connections or if gateway ops become a burden — the gateway is isolated behind an interface so swapping is contained.

---

## 10. Security & privacy architecture

**Authentication:** in-house `identity` module using vetted libraries (argon2id, `jose`, Passport strategies for Apple/Google), short JWT + rotating refresh tokens, device sessions list with remote logout, optional MFA later. Phone OTP via a provider with SMS-pumping fraud protection (e.g. Twilio Verify; DLT-registered for India; WhatsApp OTP as primary or fallback) with per-IP/per-number rate limits.
- Alternative: Amazon Cognito (cheaper liability, clunkier UX/customization, harder to link with our verification/privacy model); Auth0/Clerk (excellent, very expensive per MAU at 1M scale). **Reconsider** Cognito if the team lacks security depth for auth.

**Authorization (backend-enforced, defence in depth):**
1. Guard: authenticated + account status (banned/suspended).
2. Policy layer per module (e.g. `ActivityPolicy.canView(viewer, activity)`) combining role, membership, visibility, **blocks**, age, verification requirements.
3. Query scoping: repositories require a `viewerId` for user-facing reads; block filters are part of the base query builders, not optional.
4. **Serializer allow-lists** per audience (`PublicProfileDto`, `SelfProfileDto`, `AdminProfileDto`) — new DB columns are invisible to APIs until explicitly added.
5. **Database level:** separate roles — `migrator` (DDL), `app` (DML on app schemas), `analytics_ro` (no access to `identity`, `verification`, `messaging` bodies), `admin_ro`. **Row-Level Security deferred** (see §1.3 item 9): add it on `verification.*` / `identity.private_attributes` only if an audit or incident justifies it, using `set_config('app.user_id', …, true)` per transaction.
6. **Field-level encryption** (KMS envelope, data keys cached briefly) for phone, email, DOB; HMAC blind indexes for lookup. A DB dump alone does not reveal them.

**Privacy-first rules:**
- Never in public APIs: phone, email, exact DOB, exact user location, verification provider data, report details about the reporter, device/IP data.
- Age shown as number or band only if `show_age`; distance as bucket only.
- Photos: **strip EXIF (incl. GPS) server-side**, re-encode, generate sizes, moderate (Rekognition DetectModerationLabels) before public visibility. Private buckets; CloudFront with Origin Access Control; signed URLs for non-public content.
- Data minimization & retention: verification artifacts held by provider only; notifications 90 days; deleted accounts anonymized (messages show "Deleted user") and hard-deleted after grace period; logs redact PII; no message bodies in push payloads.
- User rights: export my data, delete my account (DPDP), consent records.
- Admin access to private data via explicit "reveal" actions, reason required, audit-logged; admin app on SSO + MFA, internal ALB/VPN or Verified Access.

**Platform security:** AWS WAF (managed rule sets, rate-based rules, bot control on auth endpoints), Redis rate limiting per user/IP/route, Secrets Manager + KMS, least-privilege IAM per ECS task role, private subnets for all compute/data, TLS everywhere, Dependabot/Renovate + SCA + container image scanning (ECR/Inspector), GuardDuty, Security Hub, CloudTrail (org-wide, immutable S3).

---

## 11. AWS infrastructure recommendation

- **Region:** `ap-south-1` (Mumbai) primary; `ap-south-2` (Hyderabad) for DR copies.
- **Accounts:** AWS Organizations with separate `dev`, `staging`, `prod` (and later `security/log-archive`) accounts. IAM Identity Center for humans.
- **Network:** VPC per env, 2 AZs (3 in Phase 4), public subnets (ALB, NAT), private subnets (ECS, RDS, ElastiCache). VPC endpoints for S3, ECR, Secrets Manager, CloudWatch to cut NAT cost. One NAT in dev/staging, one per AZ in prod.
- **Compute:** ECS Fargate (Graviton/ARM64 — ~20% cheaper). ECR for images.
- **Edge:** Route 53, ACM, CloudFront, WAF.
- **Data:** RDS PostgreSQL Multi-AZ; ElastiCache for Valkey (Multi-AZ replica in prod); S3 (media, backups, logs).
- **Messaging services:** SES (email), OTP provider (SMS/WhatsApp), FCM/APNs via Expo Push initially.
- **IaC:** **AWS CDK in TypeScript** (same language as the team; Terraform is the alternative if multi-cloud or an existing Terraform practice exists).
- **ECS Fargate vs Kubernetes (EKS):** Fargate has no control plane cost/ops, no node management, integrates natively with ALB/IAM/CloudWatch. EKS only pays off with many services, a platform team, or need for the k8s ecosystem. **Reconsider** at ~15–20+ independently deployed services or a dedicated platform team.

---

## 12. CI/CD & deployment

- **GitHub Actions** with OIDC to AWS (no long-lived keys).
- PR pipeline: lint, typecheck, unit tests, **integration tests with Testcontainers (postgis/postgis + valkey)**, boundary check (dependency-cruiser), OpenAPI diff (breaking-change detection), migration lint (e.g. squawk for unsafe DDL), build.
- Main → build ARM64 images → push ECR → deploy to **staging** automatically → smoke + E2E (Playwright web, Maestro mobile) → manual approval → **prod**.
- **Migrations** run as a one-off ECS task before service rollout; **expand/contract only** (add column → backfill → switch code → drop later); no locking DDL on large tables (`CREATE INDEX CONCURRENTLY`).
- **ECS deploys:** rolling with deployment circuit breaker + automatic rollback at launch; ECS native blue/green in Phase 3.
- **Mobile:** EAS Build + EAS Submit to stores; EAS Update for OTA JS updates per channel (staging/production); store releases gated by staging QA.
- **Feature flags** (simple DB/Redis-backed at launch; a managed service later) to decouple deploy from release and to keep old mobile clients working.

---

## 13. Monitoring, logging, alerting

- **Tracing/metrics:** OpenTelemetry SDK in NestJS → AWS X-Ray/CloudWatch (launch, cheapest) — keep OTel so moving to Grafana Cloud/Datadog/Honeycomb later is config-only.
- **Logs:** structured JSON (pino) with request id, user id (hashed), PII redaction; CloudWatch Logs with retention policies (30 days hot, archive to S3).
- **Client errors:** Sentry for web + React Native (crashes, performance, release health), with PII scrubbing.
- **DB:** CloudWatch Database Insights, pg_stat_statements, slow query log (> 200ms).
- **Business/safety metrics:** sign-ups, verification funnel, activities created/joined, messages/min, reports/hour, grievance SLA compliance.
- **Alerts (PagerDuty/Opsgenie or SNS→Slack at launch):** API 5xx > 1% (5 min), p95 latency > SLO, DB CPU > 80%, free storage < 20%, connections > 80%, replica lag > 2s, Valkey memory > 75% / evictions on queue node, queue oldest-job age > threshold, failed jobs spike, socket disconnect spike, OTP send spike (fraud), WAF block spike, grievance SLA breach.
- **SLOs (initial):** API availability 99.9%; p95 read < 200ms, write < 300ms; message delivery to online recipient p95 < 500ms.

---

## 14. Backup & disaster recovery

| Component | Backup | RPO | RTO |
|---|---|---|---|
| Postgres | RDS automated backups + PITR (retention 14–35 days); Multi-AZ synchronous standby; AWS Backup daily snapshots copied **cross-region (ap-south-2)** and to a separate backup account (immutable vault) | In-region ≤ 5 min (PITR); AZ failure ~0; region loss ≤ 24h at launch → ~1s with Aurora Global DB (Phase 5) | AZ: 1–2 min automatic; region: hours (IaC rebuild) at launch → < 1h later |
| S3 media | Versioning + lifecycle; cross-region replication from Phase 3 | ~minutes | — |
| Valkey | Not authoritative; daily snapshot for convenience; queue recoverable from outbox | n/a | minutes |
| Config/infra | Everything in CDK + Git; secrets replicated | — | — |

Quarterly **restore drills** (restore PITR to a new instance, run integrity checks), documented runbooks, annual region-failover game day from Phase 4.

---

## 15. Performance & load-testing strategy

- **Tools:** k6 (HTTP + WebSocket) for API; Artillery Socket.IO engine for realtime; run from a separate AWS account/region against staging sized like prod.
- **Data volume:** synthetic seed matching 12-month projections (e.g. 1M users, 2M activities, 100M messages, realistic geo clustering in dense cities).
- **Scenarios:** discovery geo-search in dense city center; popular activity join spike (capacity race correctness); chat fan-out in 500-member group; reconnect storm after deploy (all sockets reconnect within 60s); push burst; login/OTP abuse; soak test (8h) for leaks.
- **Gates:** before MVP launch, before each phase transition, and on any change to hot paths. Track max sustainable RPS per api task, sockets per realtime task, DB headroom at peak → feeds scaling thresholds above.

---

## 16. Technology decisions (ADR summary)

| Decision | Choice | Why best fit | Alternatives (why not now) | Limitations | Reconsider when |
|---|---|---|---|---|---|
| Primary DB | **PostgreSQL + PostGIS (RDS)** | Relational graph (memberships, blocks, privacy) + transactions + best-in-class geo in one engine | **MongoDB**: weak multi-doc transactions/joins for block & privacy filtering. **Firebase/Firestore**: client-side DB access model conflicts with "never access DB from clients" and backend-owned privacy; query limits; lock-in; cost at scale | Single-writer ceiling | §5.4 triggers |
| Backend | **NestJS (TypeScript) modular monolith** | Shared types with web/mobile, DI + modules map to domains, strong ecosystem (Socket.IO, BullMQ, OTel) | **Go**: better CPU/memory efficiency & concurrency, but no shared types, slower product iteration for this team. **Laravel**: productive, but second language, weaker realtime story, no type sharing | Node single-thread CPU limits for heavy compute | CPU-bound hot paths (ranking, gateway at 500k+ sockets) → rewrite that one component in Go |
| Web | **Next.js** | SSR/ISR for public activity pages, SEO, share previews, React shared skills | **Vite SPA**: simpler, but no SEO. **Remix/React Router 7**: viable equal. **Astro**: content sites, not apps | Next.js complexity (server components caching) | If SEO is irrelevant → Vite SPA |
| Mobile | **React Native + Expo (EAS)** | One codebase iOS/Android, shared TS contracts/logic with web, OTA updates | **Flutter**: excellent UI perf, but Dart breaks type sharing. **Native ×2**: best perf/platform features, ~2× cost | Heavy native features (AR, complex video) need native modules | Product needs deep native capabilities |
| Cache | **ElastiCache for Valkey** | Managed, Redis-compatible, cheaper than Redis OSS engine | Self-hosted Redis (ops), MemoryDB (durable, pricier) | In-memory cost | Need durable Redis → MemoryDB for queue |
| Real-time | **Socket.IO on Fargate + Redis adapter** | Rooms, acks, reconnection, auth control, same codebase, cost ∝ tasks | AppSync Events, API GW WebSockets, Ably/Pusher | We operate the gateway | > ~200k concurrent or ops burden |
| Jobs | **BullMQ + Postgres outbox** | Delayed jobs (reminders hours ahead), priorities, rate limits, retries/backoff, DLQ; outbox gives durability | **SQS**: durable & zero-ops, but 15-min max delay, no priorities, scheduling needs EventBridge Scheduler | Redis-backed | Cross-service events after extraction → SQS/SNS or EventBridge |
| Infra | **ECS Fargate (ARM)** | Lowest ops for container workloads | EKS, App Runner (limited networking/WebSocket control), Lambda (bad fit for sockets/long jobs) | Less ecosystem than k8s | 15–20+ services / platform team |
| ORM | **Drizzle** | SQL-first, PostGIS-friendly, reviewable migrations | Prisma, Kysely, TypeORM | Younger ecosystem | — |
| IaC | **AWS CDK (TS)** | Same language, high-level constructs | Terraform | AWS-only | Multi-cloud needs |
| Search | **Postgres FTS (`simple`) + pg_trgm** | Good enough for titles/interests at launch, language-agnostic | OpenSearch | Ranking limited, no Indic stemming | Search relevance/latency needs |

---

## 17. Launch vs prepare vs later

**Implement at launch:** modular monolith (3 runtime roles), one RDS Multi-AZ, schema-per-domain, PostGIS, partitioned messages/notifications, outbox + BullMQ, Socket.IO + Redis adapter, Valkey, S3 media pipeline with EXIF strip + moderation, verification via provider, field encryption, WAF, OTel + Sentry, CI/CD, PITR + cross-region snapshot copy, grievance SLA tracking, load tests.

**Prepare architecturally (zero/low cost now):** module boundaries enforced in CI; no FKs from messaging/notifications to other schemas; read/write repository separation (so replicas can be added via config); H3 cell columns; realtime behind an interface; idempotency everywhere; OTel vendor-neutral; UUIDv7 ids; API versioning + min-version gate; messaging design that allows adding traceability if legally required.

**Only when growth justifies:** connection pooler, read replicas, Aurora, Valkey cluster mode / separate queue cluster, OpenSearch, messaging DB split, warehouse, multi-region DR, Go rewrite of gateway, managed realtime, RLS, EKS, Kafka (likely never needed — SNS/SQS/EventBridge cover it).

---

## 18. Estimated infrastructure growth stages (order-of-magnitude, USD/month, prod only, on-demand pricing)

| Stage | Users | Shape | ~Cost |
|---|---|---|---|
| 0 Dev/Staging | team | single-AZ small RDS, 1 task each, 1 NAT | $150–350 per env |
| 1 Launch | < 20k MAU, < 1k concurrent | RDS t4g/m7g.large Multi-AZ; Valkey small + replica; api 2×(0.5vCPU/1GB), realtime 2, worker 1, web 2; ALB; CloudFront; WAF | $600–1,200 |
| 2 Traction | 20k–150k MAU, ~5–10k concurrent | RDS r7g.large/xlarge Multi-AZ + 1 replica; pooler; Valkey split cache/queue; 4–10 api tasks; Savings Plans | $2,500–6,000 |
| 3 Growth | 150k–1M MAU, 20–60k concurrent | Aurora r7g.2xlarge writer + 2 readers; messaging split to own cluster; Valkey cluster mode; OpenSearch small; warehouse | $10,000–30,000 |
| 4 Scale | 1M+ MAU, 100k+ concurrent | multi-cluster Postgres, possible message store change, multi-region DR, extracted services where triggers met | $30,000+ |

Third-party services (verification per check, OTP per message, Sentry, maps API) are usage-based and can rival infra cost — budget separately; OTP and ID verification are the most expensive per user.

---

## 19. Phased roadmap

**Phase 1 — Architecture foundation (2–3 wks)**
Monorepo skeleton; ADRs in `docs/architecture/`; CDK base (accounts, VPC, ECR, RDS, Valkey, S3, CloudFront) for dev/staging; NestJS app with module skeletons + boundary checks; Drizzle + migrations; contracts package + OpenAPI client generation; CI pipeline with Testcontainers; observability baseline. Start TRAI DLT registration and verification-provider evaluation.

**Phase 2 — MVP (3–5 months realistic with 4–6 engineers)**
Identity (email/Apple/Google + phone OTP), profiles + privacy, interests, media pipeline, activities + participation + discovery (PostGIS), messaging (Socket.IO + outbox + push), notifications, blocks/reports, minimal admin moderation; web + mobile MVP; staging environment end-to-end. Groups may be deferred to post-MVP.

**Phase 3 — Production readiness (3–4 wks)**
Prod account, Multi-AZ everything, WAF rules, rate limits, field encryption, verification provider integration, admin app on SSO with audit log, grievance workflow + SLAs, backups + restore drill, alerts/SLOs/runbooks, load tests at 3× launch projection, security review/pen-test, data export/deletion flows, app store submission.

**Phase 4 — Growth & horizontal scaling (triggered)**
Connection pooler, read replicas + read routing, Valkey split (cache vs queue), H3 geo-cell caching, autoscaling on custom metrics, Savings Plans, blue/green deploys, warehouse/analytics pipeline, S3 cross-region replication, Aurora migration when justified.

**Phase 5 — Large-scale optimization (triggered)**
Extract messaging (own DB, possibly own service/deploy), OpenSearch for discovery/ranking, notifications extraction, multi-region DR (Aurora Global DB), evaluate managed realtime or Go gateway, sharding of message store if needed.

---

## 20. Verification

- Phase 1 exit check: `pnpm turbo build test` green in CI; Testcontainers integration test proves a PostGIS `ST_DWithin` query uses the GiST index (EXPLAIN); boundary check fails on an illegal cross-module import; `cdk synth`/`cdk diff` clean for dev.
- Phase 2/3 exit check: k6/Artillery scenarios in §15 meet SLOs in §13 on staging; restore drill succeeds; API response snapshot tests prove private fields (phone, DOB, exact location, verification data) never appear in public DTOs.

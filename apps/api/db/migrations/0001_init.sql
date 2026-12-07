-- Gather — initial schema.
-- One PostgreSQL database, one schema per domain (architecture plan §5–6).
-- Rules: modules write only to their own schema; messaging and notifications never FK into other
-- schemas so they can be moved to their own database later without schema surgery.

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE SCHEMA IF NOT EXISTS identity;
CREATE SCHEMA IF NOT EXISTS verification;
CREATE SCHEMA IF NOT EXISTS profile;
CREATE SCHEMA IF NOT EXISTS discovery;
CREATE SCHEMA IF NOT EXISTS activity;
CREATE SCHEMA IF NOT EXISTS messaging;
CREATE SCHEMA IF NOT EXISTS notifications;
CREATE SCHEMA IF NOT EXISTS safety;
CREATE SCHEMA IF NOT EXISTS platform;

-- ---------------------------------------------------------------- identity (private)

CREATE TABLE identity.users (
  id          uuid PRIMARY KEY,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'banned', 'deleted')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz
);

-- Phone numbers are AES-256-GCM encrypted; lookups use an HMAC blind index.
CREATE TABLE identity.phone_numbers (
  user_id         uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  phone_encrypted text NOT NULL,
  phone_hmac      text NOT NULL UNIQUE,
  verified_at     timestamptz
);

-- Only the birth year is stored (enough for 18+ and age display); never the exact date.
CREATE TABLE identity.private_attributes (
  user_id    uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  birth_year smallint CHECK (birth_year BETWEEN 1900 AND 2100)
);

CREATE TABLE identity.otp_challenges (
  id          uuid PRIMARY KEY,
  phone_hmac  text NOT NULL,
  code_hash   text NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  expires_at  timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_challenges_phone_idx ON identity.otp_challenges (phone_hmac, created_at DESC);

-- Refresh tokens: opaque, hashed, rotated; reuse of a rotated token revokes the whole family.
CREATE TABLE identity.sessions (
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  family_id          uuid NOT NULL,
  refresh_token_hash text NOT NULL UNIQUE,
  device_name        text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  last_used_at       timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL,
  revoked_at         timestamptz,
  replaced_by        uuid
);
CREATE INDEX sessions_user_idx ON identity.sessions (user_id);
CREATE INDEX sessions_family_idx ON identity.sessions (family_id);

-- ---------------------------------------------------------------- verification (results only)

-- We never store documents, document numbers, selfies or face data — only the provider's verdict.
CREATE TABLE verification.records (
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  type               text NOT NULL CHECK (type IN ('phone', 'photo', 'id')),
  status             text NOT NULL CHECK (status IN ('pending', 'verified', 'failed', 'expired', 'revoked')),
  provider           text NOT NULL,
  provider_reference text,
  verified_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_records_user_idx ON verification.records (user_id, type, status);

-- ---------------------------------------------------------------- profile

CREATE TABLE profile.profiles (
  user_id      uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  display_name text NOT NULL DEFAULT '',
  bio          text NOT NULL DEFAULT '' CHECK (length(bio) <= 160),
  city         text NOT NULL DEFAULT 'Bengaluru',
  avatar_color text NOT NULL DEFAULT 'lime',
  photo_url    text,
  interests    text[] NOT NULL DEFAULT '{}',
  onboarded_at timestamptz,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE profile.privacy_settings (
  user_id          uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  discoverable     boolean NOT NULL DEFAULT true,
  show_age         boolean NOT NULL DEFAULT true,
  show_distance    boolean NOT NULL DEFAULT true,
  who_can_message  text NOT NULL DEFAULT 'verified' CHECK (who_can_message IN ('everyone', 'verified', 'nobody')),
  activity_history text NOT NULL DEFAULT 'connections' CHECK (activity_history IN ('public', 'connections', 'private')),
  show_on_map      boolean NOT NULL DEFAULT false
);

-- ---------------------------------------------------------------- discovery (location)

-- Named areas; used to label positions without revealing them.
CREATE TABLE discovery.areas (
  name text PRIMARY KEY,
  city text NOT NULL,
  geog geography(Point, 4326) NOT NULL
);
CREATE INDEX areas_geog_idx ON discovery.areas USING gist (geog);

-- Positions are snapped to a ~500 m grid by the API before they are written. Raw GPS is never stored.
CREATE TABLE discovery.user_locations (
  user_id    uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  geog       geography(Point, 4326) NOT NULL,
  area       text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_locations_geog_idx ON discovery.user_locations USING gist (geog);

CREATE TABLE discovery.vibes (
  user_id    uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  emoji      text NOT NULL,
  text       text NOT NULL CHECK (length(text) BETWEEN 2 AND 40),
  expires_at timestamptz NOT NULL
);
CREATE INDEX vibes_expires_idx ON discovery.vibes (expires_at);

-- ---------------------------------------------------------------- activity

CREATE TABLE activity.activities (
  id                uuid PRIMARY KEY,
  host_id           uuid NOT NULL REFERENCES identity.users(id),
  title             text NOT NULL CHECK (length(title) BETWEEN 4 AND 60),
  description       text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  category          text NOT NULL,
  format            text NOT NULL CHECK (format IN ('one_on_one', 'group')),
  starts_at         timestamptz NOT NULL,
  duration_mins     int NOT NULL CHECK (duration_mins BETWEEN 15 AND 1440),
  area              text NOT NULL,
  venue             text NOT NULL,                          -- revealed to approved members only
  location_approx   geography(Point, 4326) NOT NULL,        -- area centre; what discovery uses
  capacity          int NOT NULL CHECK (capacity BETWEEN 2 AND 50),
  participant_count int NOT NULL DEFAULT 1,
  join_policy       text NOT NULL CHECK (join_policy IN ('open', 'approval')),
  visibility        text NOT NULL CHECK (visibility IN ('public', 'verified_only')),
  status            text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'cancelled')),
  emoji             text,
  conversation_id   uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activities_capacity_ck CHECK (participant_count <= capacity)
);
CREATE INDEX activities_geo_idx ON activity.activities USING gist (location_approx);
CREATE INDEX activities_status_start_idx ON activity.activities (status, starts_at);
CREATE INDEX activities_host_idx ON activity.activities (host_id, starts_at);

CREATE TABLE activity.participants (
  activity_id  uuid NOT NULL REFERENCES activity.activities(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES identity.users(id),
  role         text NOT NULL CHECK (role IN ('host', 'participant')),
  status       text NOT NULL CHECK (status IN ('requested', 'approved', 'declined', 'left', 'removed')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at   timestamptz,
  PRIMARY KEY (activity_id, user_id)
);
CREATE INDEX participants_user_idx ON activity.participants (user_id, status);

-- ---------------------------------------------------------------- messaging (no cross-schema FKs)

CREATE TABLE messaging.conversations (
  id              uuid PRIMARY KEY,
  type            text NOT NULL CHECK (type IN ('direct', 'activity')),
  activity_id     uuid,
  title           text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  last_message_at timestamptz
);

CREATE TABLE messaging.direct_pairs (
  user_low        uuid NOT NULL,
  user_high       uuid NOT NULL,
  conversation_id uuid NOT NULL REFERENCES messaging.conversations(id) ON DELETE CASCADE,
  PRIMARY KEY (user_low, user_high),
  CHECK (user_low < user_high)
);

CREATE TABLE messaging.members (
  conversation_id uuid NOT NULL REFERENCES messaging.conversations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL,
  joined_at       timestamptz NOT NULL DEFAULT now(),
  left_at         timestamptz,
  last_read_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX members_user_idx ON messaging.members (user_id) WHERE left_at IS NULL;

-- Append-only, range-partitioned by month. A maintenance job creates future partitions;
-- the default partition catches anything outside them.
CREATE TABLE messaging.messages (
  id              uuid NOT NULL,
  conversation_id uuid NOT NULL,
  sender_id       uuid NOT NULL,
  body            text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  created_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
CREATE TABLE messaging.messages_default PARTITION OF messaging.messages DEFAULT;
CREATE INDEX messages_conversation_idx ON messaging.messages (conversation_id, created_at DESC);

-- Client retries carry the same client_msg_id; this makes sends idempotent.
CREATE TABLE messaging.client_message_ids (
  sender_id     uuid NOT NULL,
  client_msg_id text NOT NULL,
  message_id    uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sender_id, client_msg_id)
);

-- ---------------------------------------------------------------- notifications (no cross-schema FKs)

CREATE TABLE notifications.notifications (
  id              uuid PRIMARY KEY,
  user_id         uuid NOT NULL,
  kind            text NOT NULL,
  title           text NOT NULL,
  body            text NOT NULL,
  activity_id     uuid,
  conversation_id uuid,
  actor_id        uuid,
  resolved        text CHECK (resolved IN ('approved', 'declined')),
  read_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications.notifications (user_id, created_at DESC);

-- ---------------------------------------------------------------- safety

CREATE TABLE safety.blocks (
  blocker_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
CREATE INDEX blocks_blocked_idx ON safety.blocks (blocked_id);

-- IT Rules 2021: acknowledge within 24 h, resolve within 15 days — tracked per report.
CREATE TABLE safety.reports (
  id              uuid PRIMARY KEY,
  reporter_id     uuid NOT NULL REFERENCES identity.users(id),
  subject_type    text NOT NULL CHECK (subject_type IN ('user', 'activity', 'message', 'conversation')),
  subject_id      text NOT NULL,
  reason          text NOT NULL,
  details         text NOT NULL DEFAULT '' CHECK (length(details) <= 1000),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'triaged', 'actioned', 'dismissed')),
  acknowledge_by  timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  resolve_by      timestamptz NOT NULL DEFAULT now() + interval '15 days',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reports_open_idx ON safety.reports (status, resolve_by);

-- ---------------------------------------------------------------- platform

-- Transactional outbox: written in the same transaction as the change, relayed by the worker.
CREATE TABLE platform.outbox (
  id           uuid PRIMARY KEY,
  event_type   text NOT NULL,
  payload      jsonb NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  attempts     int NOT NULL DEFAULT 0,
  last_error   text
);
CREATE INDEX outbox_pending_idx ON platform.outbox (created_at) WHERE published_at IS NULL;

-- ---------------------------------------------------------------- reference data

INSERT INTO discovery.areas (name, city, geog) VALUES
  ('HSR Layout',   'Bengaluru', ST_SetSRID(ST_MakePoint(77.6474, 12.9116), 4326)::geography),
  ('Koramangala',  'Bengaluru', ST_SetSRID(ST_MakePoint(77.6245, 12.9352), 4326)::geography),
  ('Indiranagar',  'Bengaluru', ST_SetSRID(ST_MakePoint(77.6412, 12.9719), 4326)::geography),
  ('Jayanagar',    'Bengaluru', ST_SetSRID(ST_MakePoint(77.5838, 12.9308), 4326)::geography),
  ('MG Road',      'Bengaluru', ST_SetSRID(ST_MakePoint(77.6050, 12.9756), 4326)::geography),
  ('Basavanagudi', 'Bengaluru', ST_SetSRID(ST_MakePoint(77.5737, 12.9425), 4326)::geography),
  ('Hebbal',       'Bengaluru', ST_SetSRID(ST_MakePoint(77.5970, 13.0358), 4326)::geography),
  ('Cubbon Park',  'Bengaluru', ST_SetSRID(ST_MakePoint(77.5929, 12.9763), 4326)::geography),
  ('Malleshwaram', 'Bengaluru', ST_SetSRID(ST_MakePoint(77.5710, 13.0035), 4326)::geography),
  ('Whitefield',   'Bengaluru', ST_SetSRID(ST_MakePoint(77.7500, 12.9698), 4326)::geography),
  ('Domlur',       'Bengaluru', ST_SetSRID(ST_MakePoint(77.6387, 12.9610), 4326)::geography),
  ('BTM Layout',   'Bengaluru', ST_SetSRID(ST_MakePoint(77.6101, 12.9166), 4326)::geography);

-- Standout features: attendance/reliability, trusted contacts, plan shares, SOS.

ALTER TABLE activity.participants
  ADD COLUMN IF NOT EXISTS checked_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS attendance text
    CHECK (attendance IS NULL OR attendance IN ('present', 'no_show'));

CREATE INDEX IF NOT EXISTS participants_checkin_idx
  ON activity.participants (activity_id)
  WHERE checked_in_at IS NOT NULL;

-- Replace stats view with reliability from check-ins / host marks.
DROP VIEW IF EXISTS activity.user_stats;
CREATE VIEW activity.user_stats AS
SELECT u.id AS user_id,
       (SELECT count(*)::int FROM activity.activities a
         WHERE a.host_id = u.id AND a.status = 'published') AS hosted,
       (SELECT count(*)::int FROM activity.participants p
         JOIN activity.activities a ON a.id = p.activity_id
         WHERE p.user_id = u.id AND p.role = 'participant' AND p.status = 'approved'
           AND a.starts_at < now()
           AND (p.attendance = 'present' OR p.checked_in_at IS NOT NULL)) AS attended,
       COALESCE((
         SELECT CASE
           WHEN count(*) FILTER (WHERE p.attendance IS NOT NULL OR p.checked_in_at IS NOT NULL) = 0 THEN 100
           ELSE round(
             100.0 * count(*) FILTER (
               WHERE p.attendance = 'present' OR (p.attendance IS NULL AND p.checked_in_at IS NOT NULL)
             ) / NULLIF(
               count(*) FILTER (WHERE p.attendance IS NOT NULL OR p.checked_in_at IS NOT NULL), 0
             )
           )::int
         END
         FROM activity.participants p
         JOIN activity.activities a ON a.id = p.activity_id
         WHERE p.user_id = u.id AND p.role = 'participant' AND p.status = 'approved'
           AND a.starts_at < now() - interval '2 hours'
       ), 100) AS reliability
FROM identity.users u;

-- Trusted contact for share-my-plan + SOS (phone encrypted; never shown to other users).
CREATE TABLE IF NOT EXISTS safety.trusted_contacts (
  user_id         uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
  name            text NOT NULL CHECK (length(name) BETWEEN 2 AND 40),
  phone_encrypted text NOT NULL,
  phone_hmac      text NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- Opaque share links so a trusted contact can see plan window without an account.
CREATE TABLE IF NOT EXISTS safety.plan_shares (
  id           uuid PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  activity_id  uuid NOT NULL,
  token        text NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS plan_shares_user_idx ON safety.plan_shares (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS plan_shares_activity_idx ON safety.plan_shares (activity_id);

CREATE TABLE IF NOT EXISTS safety.sos_events (
  id           uuid PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  activity_id  uuid,
  lat          double precision,
  lng          double precision,
  note         text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sos_events_user_idx ON safety.sos_events (user_id, created_at DESC);

-- Push device tokens for FCM/APNs (India Android-first).
CREATE TABLE IF NOT EXISTS notifications.device_tokens (
  user_id     uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  token       text NOT NULL,
  platform    text NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, token)
);

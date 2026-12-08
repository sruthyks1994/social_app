-- Photos, plan reminders, admin triage, and media object keys.

CREATE TABLE IF NOT EXISTS profile.photos (
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  storage_key        text NOT NULL UNIQUE,
  content_type       text NOT NULL DEFAULT 'image/jpeg',
  byte_size          int NOT NULL DEFAULT 0,
  moderation_status  text NOT NULL DEFAULT 'pending'
                       CHECK (moderation_status IN ('pending', 'approved', 'rejected')),
  is_primary         boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  processed_at       timestamptz
);
CREATE INDEX IF NOT EXISTS photos_user_idx ON profile.photos (user_id, created_at DESC);

ALTER TABLE activity.activities
  ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;

ALTER TABLE safety.reports
  ADD COLUMN IF NOT EXISTS acknowledged_at timestamptz;

CREATE TABLE IF NOT EXISTS safety.moderation_actions (
  id              uuid PRIMARY KEY,
  report_id       uuid REFERENCES safety.reports(id) ON DELETE SET NULL,
  target_user_id  uuid,
  action          text NOT NULL CHECK (action IN ('acknowledge', 'dismiss', 'warn', 'suspend', 'ban', 'content_removed')),
  notes           text NOT NULL DEFAULT '',
  admin_key_hint  text NOT NULL DEFAULT 'admin',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS moderation_actions_report_idx ON safety.moderation_actions (report_id);

CREATE TABLE IF NOT EXISTS platform.job_runs (
  job_name    text PRIMARY KEY,
  last_run_at timestamptz NOT NULL DEFAULT now(),
  last_ok     boolean NOT NULL DEFAULT true,
  detail      text
);

-- Hierarchical interests, community tags, place favorites, and review_status hooks for Support.

-- Fuzzy search helpers are implemented in app code (PGlite has no pg_trgm). Real Postgres may
-- still benefit from btree indexes on normalized_key / name.

CREATE TABLE profile.interest_catalog (
  id              uuid PRIMARY KEY,
  slug            text NOT NULL,
  name            text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 40),
  normalized_key  text NOT NULL,
  parent_id       uuid REFERENCES profile.interest_catalog(id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('parent', 'sub')),
  source          text NOT NULL CHECK (source IN ('system', 'user')),
  created_by      uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  usage_count     integer NOT NULL DEFAULT 0,
  review_status   text NOT NULL DEFAULT 'pending'
                    CHECK (review_status IN ('approved', 'pending', 'rejected')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT interest_catalog_parent_kind CHECK (
    (kind = 'parent' AND parent_id IS NULL) OR (kind = 'sub' AND parent_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX interest_catalog_normalized_key_uidx
  ON profile.interest_catalog (normalized_key);
CREATE UNIQUE INDEX interest_catalog_slug_uidx
  ON profile.interest_catalog (slug);
CREATE INDEX interest_catalog_parent_idx
  ON profile.interest_catalog (parent_id);
CREATE INDEX interest_catalog_review_idx
  ON profile.interest_catalog (review_status);

CREATE TABLE profile.user_interests (
  user_id     uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  interest_id uuid NOT NULL REFERENCES profile.interest_catalog(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, interest_id)
);

CREATE INDEX user_interests_interest_idx ON profile.user_interests (interest_id);

CREATE TABLE discovery.places (
  id                uuid PRIMARY KEY,
  name              text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 80),
  normalized_key    text NOT NULL,
  provider          text NOT NULL CHECK (provider IN ('osm', 'user', 'seed')),
  provider_place_id text,
  geog              geography(Point, 4326),
  area              text,
  category          text NOT NULL DEFAULT 'restaurant',
  review_status     text NOT NULL DEFAULT 'pending'
                      CHECK (review_status IN ('approved', 'pending', 'rejected')),
  created_by        uuid REFERENCES identity.users(id) ON DELETE SET NULL,
  usage_count       integer NOT NULL DEFAULT 0,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX places_normalized_key_uidx ON discovery.places (normalized_key);
CREATE UNIQUE INDEX places_provider_id_uidx
  ON discovery.places (provider, provider_place_id)
  WHERE provider_place_id IS NOT NULL;
CREATE INDEX places_geog_idx ON discovery.places USING gist (geog);
CREATE INDEX places_review_idx ON discovery.places (review_status);

CREATE TABLE discovery.user_places (
  user_id     uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
  place_id    uuid NOT NULL REFERENCES discovery.places(id) ON DELETE CASCADE,
  interest_id uuid REFERENCES profile.interest_catalog(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, place_id)
);

CREATE INDEX user_places_place_idx ON discovery.user_places (place_id);

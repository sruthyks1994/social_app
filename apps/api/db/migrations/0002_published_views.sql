-- Read-only views each module publishes for the others. Modules read another domain only through
-- these (or the owner's service), never its tables — so a domain can move without breaking readers.

-- identity → age only (never the birth year itself outside identity).
CREATE VIEW identity.ages AS
SELECT user_id, (extract(year FROM now())::int - birth_year) AS age
FROM identity.private_attributes
WHERE birth_year IS NOT NULL;

-- verification → public badges only.
CREATE VIEW verification.badges AS
SELECT u.id AS user_id,
       bool_or(r.type = 'phone' AND r.status = 'verified') IS TRUE AS phone,
       bool_or(r.type = 'photo' AND r.status = 'verified') IS TRUE AS photo,
       bool_or(r.type = 'id'    AND r.status = 'verified') IS TRUE AS id
FROM identity.users u
LEFT JOIN verification.records r ON r.user_id = u.id
GROUP BY u.id;

-- activity → per-user stats for profiles.
CREATE VIEW activity.user_stats AS
SELECT u.id AS user_id,
       (SELECT count(*) FROM activity.activities a WHERE a.host_id = u.id AND a.status = 'published')::int AS hosted,
       (SELECT count(*) FROM activity.participants p JOIN activity.activities a ON a.id = p.activity_id
         WHERE p.user_id = u.id AND p.role = 'participant' AND p.status = 'approved' AND a.starts_at < now())::int AS attended
FROM identity.users u;

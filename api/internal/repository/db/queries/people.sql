-- name: ListFriends :many
-- A deleted friend stays: the balances and their shared history stay correct.
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at
FROM friendships f
JOIN users u ON u.id = CASE
    WHEN f.user_low_id = sqlc.arg(user_id)::uuid THEN f.user_high_id
    ELSE f.user_low_id
END
WHERE f.user_low_id = sqlc.arg(user_id)::uuid OR f.user_high_id = sqlc.arg(user_id)::uuid
ORDER BY lower(u.name), u.id;

-- name: SearchPeople :many
-- Friends and current co-members, members before placeholders, then by name.
-- A deleted person is never offered for a new expense, group or invite. An empty query
-- matches every known person; ListKnownPeople relies on that (row_limit null = no cap).
WITH known AS (
    SELECT CASE
        WHEN f.user_low_id = sqlc.arg(user_id)::uuid THEN f.user_high_id
        ELSE f.user_low_id
    END AS user_id
    FROM friendships f
    WHERE f.user_low_id = sqlc.arg(user_id)::uuid OR f.user_high_id = sqlc.arg(user_id)::uuid
    UNION
    SELECT other.user_id
    FROM group_members mine
    JOIN group_members other ON other.group_id = mine.group_id AND other.removed_at IS NULL
    WHERE mine.user_id = sqlc.arg(user_id)::uuid AND mine.removed_at IS NULL
)
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at
FROM users u
JOIN known k ON k.user_id = u.id
WHERE u.id <> sqlc.arg(user_id)::uuid
  AND u.deleted_at IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE (b.blocker_id = sqlc.arg(user_id)::uuid AND b.blocked_id = u.id)
         OR (b.blocker_id = u.id AND b.blocked_id = sqlc.arg(user_id)::uuid)
  )
  AND (
    sqlc.arg(query)::text = ''
    OR u.name ILIKE '%' || sqlc.arg(query)::text || '%'
    OR u.email ILIKE '%' || sqlc.arg(query)::text || '%'
  )
ORDER BY (NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)), lower(u.name), u.id
LIMIT sqlc.narg(row_limit)::int;

-- name: AddFriend :exec
-- Friendships are unordered; the canonical row keeps user_low_id < user_high_id.
INSERT INTO friendships (user_low_id, user_high_id)
VALUES (
    LEAST(sqlc.arg(user_a_id)::uuid, sqlc.arg(user_b_id)::uuid),
    GREATEST(sqlc.arg(user_a_id)::uuid, sqlc.arg(user_b_id)::uuid)
)
ON CONFLICT DO NOTHING;

-- name: DeleteFriend :execrows
DELETE FROM friendships
WHERE user_low_id = LEAST(sqlc.arg(user_a_id)::uuid, sqlc.arg(user_b_id)::uuid)
  AND user_high_id = GREATEST(sqlc.arg(user_a_id)::uuid, sqlc.arg(user_b_id)::uuid);

-- name: IsFriend :one
SELECT EXISTS (
    SELECT 1
    FROM friendships
    WHERE user_low_id = LEAST(sqlc.arg(user_a_id)::uuid, sqlc.arg(user_b_id)::uuid)
      AND user_high_id = GREATEST(sqlc.arg(user_a_id)::uuid, sqlc.arg(user_b_id)::uuid)
);

-- name: IsKnownPerson :one
-- A person I know is a friend or a current co-member.
SELECT EXISTS (
    SELECT 1
    FROM users u
    WHERE u.id = sqlc.arg(person_id)::uuid
      AND u.id <> sqlc.arg(user_id)::uuid
      AND (
        EXISTS (
            SELECT 1
            FROM friendships f
            WHERE f.user_low_id = LEAST(sqlc.arg(user_id)::uuid, sqlc.arg(person_id)::uuid)
              AND f.user_high_id = GREATEST(sqlc.arg(user_id)::uuid, sqlc.arg(person_id)::uuid)
        )
        OR EXISTS (
            SELECT 1
            FROM group_members mine
            JOIN group_members other ON other.group_id = mine.group_id
            WHERE mine.user_id = sqlc.arg(user_id)::uuid AND mine.removed_at IS NULL
              AND other.user_id = sqlc.arg(person_id)::uuid AND other.removed_at IS NULL
        )
      )
);

-- name: UpdatePlaceholder :one
UPDATE users
SET name = sqlc.arg(name)::text,
    email = sqlc.narg('email'),
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)::uuid
  AND NOT EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id)
  AND deleted_at IS NULL
RETURNING id, email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id) AS has_identity, name, avatar_url, default_currency,
          created_by_user_id, created_at, updated_at, deleted_at;

-- name: CreateUser :one
INSERT INTO users (
    id,
    email,
    name,
    avatar_url,
    default_currency,
    created_by_user_id,
    created_at,
    updated_at,
    onboarded_at
) VALUES (
    $1,
    $2,
    $3,
    $4,
    $5,
    $6,
    $7,
    $8,
    $9
)
RETURNING id, email, name, avatar_url, default_currency, created_by_user_id,
          created_at, updated_at, onboarded_at, deleted_at;

-- name: GetUserByID :one
SELECT u.id, u.email, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
       u.deleted_at,
       EXISTS (
           SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
       ) AS has_identity
FROM users u
WHERE u.id = $1;

-- name: GetUserByEmail :one
SELECT u.id, u.email, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
       u.deleted_at,
       EXISTS (
           SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
       ) AS has_identity
FROM users u
WHERE u.email = $1;

-- name: UpdateUserProfile :one
-- Null arguments leave the current value alone so PATCH /v1/me can update the
-- name, the default currency, or both. A request that authenticated before the
-- deletion commits must not write a name back onto the deleted row.
UPDATE users u
SET name = COALESCE(sqlc.narg('name'), u.name),
    default_currency = COALESCE(sqlc.narg('default_currency'), u.default_currency),
    updated_at = $2
WHERE u.id = $1
  AND u.deleted_at IS NULL
RETURNING u.id, u.email, u.name, u.avatar_url, u.default_currency,
          u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
          u.deleted_at,
          EXISTS (
              SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
          ) AS has_identity;

-- name: CompleteOnboarding :one
UPDATE users u
SET onboarded_at = COALESCE(u.onboarded_at, $2)
WHERE u.id = $1
  AND u.deleted_at IS NULL
RETURNING u.id, u.email, u.name, u.avatar_url, u.default_currency,
          u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
          u.deleted_at,
          EXISTS (
              SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
          ) AS has_identity;

-- name: SetUserAvatar :one
-- Replaces the person's avatar and returns the URL it replaced. Locking the
-- person row inside the same statement makes concurrent replacements return a
-- unique previous URL, so each cleanup retires only the file it replaced.
WITH previous AS (
    SELECT id, avatar_url
    FROM users
    WHERE id = sqlc.arg('id')::uuid
      AND deleted_at IS NULL
    FOR UPDATE
)
UPDATE users u
SET avatar_url = sqlc.arg('avatar_url')::text,
    updated_at = sqlc.arg('updated_at')
FROM previous
WHERE u.id = previous.id
RETURNING previous.avatar_url;

-- name: AvatarIsCurrent :one
SELECT EXISTS (
    SELECT 1
    FROM users
    WHERE avatar_url = sqlc.arg('avatar_url')::text
      AND deleted_at IS NULL
);

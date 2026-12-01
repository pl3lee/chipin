-- name: CreateUser :one
-- onboarded_at is set for the people a server creates already signed in: the
-- local development bypass, the App Review person, the seed commands and the
-- e2e test sign-in. A person who signs up through a provider leaves it NULL and
-- meets the first-run flow on their first start.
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

-- name: ResetOnboarding :exec
-- Test sign-in only: puts a person back at the start of the first-run flow, so
-- a suite can drive the flow for the single person the local bypass signs in.
UPDATE users
SET onboarded_at = NULL
WHERE id = $1
  AND deleted_at IS NULL;

-- name: CompleteOnboarding :one
-- The first timestamp wins, so a second call changes nothing and the response
-- says when the person finished rather than when they last asked.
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

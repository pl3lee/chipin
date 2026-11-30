-- name: CreateUser :one
INSERT INTO users (
    id,
    email,
    google_subject,
    name,
    avatar_url,
    default_currency,
    created_by_user_id,
    created_at,
    updated_at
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
RETURNING id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at;

-- name: GetUserByID :one
SELECT id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at
FROM users
WHERE id = $1;

-- name: GetUserByEmail :one
SELECT id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at
FROM users
WHERE email = $1;

-- name: GetUserByGoogleSubject :one
SELECT id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at
FROM users
WHERE google_subject = $1;

-- name: LockGoogleAccount :exec
-- Serializes Google sign-in attempts for one subject so a placeholder cannot be
-- claimed by two sign-ins at once. The lock is held until the transaction ends.
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));

-- name: ClaimPlaceholder :one
-- Turns a placeholder into a member by attaching the Google subject. The
-- google_subject IS NULL guard keeps the claim single-winner: a second sign-in
-- with the same email finds no row and resolves by subject instead. A deleted
-- person has no email, so the claim can never land on one.
UPDATE users
SET google_subject = $2,
    name = $3,
    avatar_url = $4,
    updated_at = $5
WHERE email = $1
  AND google_subject IS NULL
  AND deleted_at IS NULL
RETURNING id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at;

-- name: UpdateUserProfile :one
-- Null arguments leave the current value alone so PATCH /v1/me can update the
-- name, the default currency, or both. A request that authenticated before the
-- deletion commits must not write a name back onto the deleted row.
UPDATE users
SET name = COALESCE(sqlc.narg('name'), name),
    default_currency = COALESCE(sqlc.narg('default_currency'), default_currency),
    updated_at = $2
WHERE id = $1
  AND deleted_at IS NULL
RETURNING id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at;

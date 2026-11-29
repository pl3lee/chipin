-- name: GetAppleIdentityBySubject :one
SELECT id, user_id, apple_subject, client_id, email, is_private_email, refresh_token, created_at, updated_at
FROM apple_identities
WHERE apple_subject = $1;

-- name: GetUserByAppleSubject :one
SELECT u.id, u.google_subject, u.email, u.name, u.avatar_url, u.default_currency, u.created_by_user_id, u.created_at, u.updated_at
FROM apple_identities a
JOIN users u ON u.id = a.user_id
WHERE a.apple_subject = $1;

-- name: ClaimApplePlaceholder :one
-- Turns a placeholder into a member by attaching an Apple sign-in subject. The
-- google_subject IS NULL guard keeps the claim single-winner: a person who is
-- already a member keeps their own subject.
UPDATE users
SET google_subject = sqlc.arg('google_subject'),
    name = COALESCE(sqlc.narg('name'), name),
    updated_at = sqlc.arg('updated_at')
WHERE id = sqlc.arg('id')
  AND google_subject IS NULL
RETURNING id, google_subject, email, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at;

-- name: LockAppleAccount :exec
-- Serializes Apple sign-in attempts for one subject so two simultaneous
-- authorizations cannot create two people. The lock is held until the
-- transaction ends.
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));

-- name: CreateAppleIdentity :one
INSERT INTO apple_identities (
    id,
    user_id,
    apple_subject,
    client_id,
    email,
    is_private_email,
    refresh_token,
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
RETURNING id, user_id, apple_subject, client_id, email, is_private_email, refresh_token, created_at, updated_at;

-- name: UpdateAppleIdentityOnSignIn :one
-- Apple sends the email and the refresh token on every authorization, but a
-- value it leaves out must not erase what an earlier sign-in stored.
UPDATE apple_identities
SET client_id = sqlc.arg('client_id'),
    email = COALESCE(sqlc.narg('email'), email),
    is_private_email = sqlc.arg('is_private_email'),
    refresh_token = COALESCE(sqlc.narg('refresh_token'), refresh_token),
    updated_at = sqlc.arg('updated_at')
WHERE id = sqlc.arg('id')
RETURNING id, user_id, apple_subject, client_id, email, is_private_email, refresh_token, created_at, updated_at;

-- name: ListAppleIdentitiesByUser :many
SELECT id, user_id, apple_subject, client_id, email, is_private_email, refresh_token, created_at, updated_at
FROM apple_identities
WHERE user_id = $1
ORDER BY created_at;

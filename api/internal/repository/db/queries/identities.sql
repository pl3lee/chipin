-- name: GetSignInIdentity :one
SELECT id, user_id, provider, subject, client_id, email, email_verified,
       email_authoritative, is_private_email, refresh_token, created_at, updated_at
FROM sign_in_identities
WHERE provider = $1
  AND subject = $2;

-- name: LockSignInSubject :exec
-- Serializes sign-in attempts for one provider subject so two simultaneous
-- authorizations cannot create two people. The lock is held until the
-- transaction ends.
SELECT pg_advisory_xact_lock(hashtextextended($1, 0));

-- name: GetUserByIdentity :one
SELECT u.id, u.email, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
       u.deleted_at,
       EXISTS (
           SELECT 1 FROM sign_in_identities mine WHERE mine.user_id = u.id
       ) AS has_identity
FROM sign_in_identities si
JOIN users u ON u.id = si.user_id
WHERE si.provider = $1
  AND si.subject = $2
  AND u.deleted_at IS NULL;

-- name: GetUserByAuthoritativeEmail :one
-- The member whose identity was recorded as authoritative for this address.
-- Linking a new identity to them needs both sides: this sign-in's own
-- authoritative claim (checked by the caller) and this stored one.
SELECT u.id, u.email, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.onboarded_at,
       u.deleted_at,
       TRUE AS has_identity
FROM users u
JOIN sign_in_identities si ON si.user_id = u.id
WHERE u.email = sqlc.arg('email')::text
  AND si.email = u.email
  AND si.email_authoritative
  AND NOT EXISTS (
      SELECT 1 FROM sign_in_identities same
      WHERE same.user_id = u.id
        AND same.provider = sqlc.arg('provider')::text
  )
  AND NOT EXISTS (
      SELECT 1 FROM sign_in_disconnections disconnected
      WHERE disconnected.user_id = u.id
        AND disconnected.provider = sqlc.arg('provider')::text
  )
  AND u.deleted_at IS NULL
LIMIT 1;

-- name: LockUserForSignIn :one
-- Serializes a sign-in that is about to attach to, or refresh, this person with
-- the account deletion, which takes the same lock first.
SELECT id
FROM users
WHERE id = sqlc.arg('id')::uuid
  AND deleted_at IS NULL
FOR NO KEY UPDATE;

-- name: LockUserForDelete :one
SELECT id
FROM users
WHERE id = sqlc.arg('id')::uuid
  AND deleted_at IS NULL
FOR UPDATE;

-- name: LockUserByEmail :one
-- The caller locks the candidate by email before ClaimPlaceholder, so a loser
-- that waited on this row reads the winner's committed identity and does not
-- claim the same placeholder.
SELECT id
FROM users
WHERE email = sqlc.arg('email')
  AND deleted_at IS NULL
FOR NO KEY UPDATE;

-- name: ClaimPlaceholder :one
-- Turns a placeholder into a member by attaching an identity. The guard keeps
-- the claim single-winner: a person who already has an identity keeps it, and a
-- deleted person has no email to match. The caller inserts the identity row.
UPDATE users u
SET name = COALESCE(sqlc.narg('name'), u.name),
    avatar_url = COALESCE(sqlc.narg('avatar_url'), u.avatar_url),
    updated_at = sqlc.arg('updated_at')
WHERE u.email = sqlc.arg('email')
  AND u.deleted_at IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id
  )
RETURNING u.id, u.email, u.name, u.avatar_url, u.default_currency, u.created_by_user_id,
          u.created_at, u.updated_at, u.onboarded_at, u.deleted_at;

-- name: CreateSignInIdentity :one
INSERT INTO sign_in_identities (
    id,
    user_id,
    provider,
    subject,
    client_id,
    email,
    email_verified,
    email_authoritative,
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
    $9,
    $10,
    $11,
    $12
)
RETURNING id, user_id, provider, subject, client_id, email, email_verified,
          email_authoritative, is_private_email, refresh_token, created_at, updated_at;

-- name: UpdateSignInIdentityOnSignIn :one
-- A repeat sign-in refreshes what the provider proves now. A claim the provider
-- leaves out must not erase what an earlier sign-in stored.
UPDATE sign_in_identities
SET client_id = CASE
        WHEN sqlc.narg('refresh_token')::text IS NULL THEN client_id
        ELSE sqlc.arg('client_id')::text
    END,
    email = COALESCE(sqlc.narg('email'), email),
    email_verified = COALESCE(sqlc.narg('email_verified'), email_verified),
    email_authoritative = COALESCE(sqlc.narg('email_authoritative'), email_authoritative),
    is_private_email = sqlc.arg('is_private_email'),
    refresh_token = COALESCE(sqlc.narg('refresh_token'), refresh_token),
    updated_at = sqlc.arg('updated_at')
WHERE id = sqlc.arg('id')
RETURNING id, user_id, provider, subject, client_id, email, email_verified,
          email_authoritative, is_private_email, refresh_token, created_at, updated_at;

-- name: ListSignInIdentitiesByUser :many
SELECT id, user_id, provider, subject, client_id, email, email_verified,
       email_authoritative, is_private_email, refresh_token, created_at, updated_at
FROM sign_in_identities
WHERE user_id = $1
ORDER BY created_at;

-- name: DeleteSignInIdentitiesForUser :exec
DELETE FROM sign_in_identities
WHERE user_id = sqlc.arg(user_id)::uuid;

-- name: GetUserSignInIdentity :one
SELECT id, user_id, provider, subject, client_id, email, email_verified,
       email_authoritative, is_private_email, refresh_token, created_at, updated_at
FROM sign_in_identities
WHERE user_id = sqlc.arg(user_id)::uuid
  AND provider = sqlc.arg(provider)::text;

-- name: CountUserSignInMethods :one
SELECT count(*)
FROM sign_in_identities
WHERE user_id = sqlc.arg(user_id)::uuid
  AND provider IN ('google', 'apple', 'email');

-- name: DeleteSignInIdentity :execrows
DELETE FROM sign_in_identities
WHERE id = sqlc.arg(id)::uuid;

-- name: RecordSignInDisconnection :exec
INSERT INTO sign_in_disconnections (user_id, provider, disconnected_at)
VALUES (sqlc.arg('user_id')::uuid, sqlc.arg('provider')::text, sqlc.arg('disconnected_at'))
ON CONFLICT (user_id, provider) DO NOTHING;

-- name: ClearSignInDisconnection :exec
DELETE FROM sign_in_disconnections
WHERE user_id = sqlc.arg('user_id')::uuid
  AND provider = sqlc.arg('provider')::text;

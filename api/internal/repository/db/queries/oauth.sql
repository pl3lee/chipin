-- OAuth clients, grants, codes and tokens.

-- name: CreateOAuthClient :one
INSERT INTO oauth_clients (
    id, kind, name, uri, logo_uri, redirect_uris, grant_types,
    software_id, software_version, issued_at, metadata_expires_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
)
ON CONFLICT (id) DO UPDATE SET
    kind = EXCLUDED.kind,
    name = EXCLUDED.name,
    uri = EXCLUDED.uri,
    logo_uri = EXCLUDED.logo_uri,
    redirect_uris = EXCLUDED.redirect_uris,
    grant_types = EXCLUDED.grant_types,
    software_id = EXCLUDED.software_id,
    software_version = EXCLUDED.software_version,
    metadata_expires_at = EXCLUDED.metadata_expires_at
RETURNING *;

-- name: GetOAuthClientByID :one
SELECT * FROM oauth_clients WHERE id = $1;

-- name: DeleteOAuthClient :exec
DELETE FROM oauth_clients WHERE id = $1;

-- name: CreateOAuthGrant :one
INSERT INTO oauth_grants (
    id, user_id, client_id, scope, created_at, last_used_at, revoked_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7
)
RETURNING *;

-- name: GetOAuthGrantByID :one
SELECT * FROM oauth_grants WHERE id = $1;

-- name: ListOAuthGrantsByUser :many
SELECT * FROM oauth_grants
WHERE user_id = $1
  AND revoked_at IS NULL
ORDER BY created_at DESC;

-- name: TouchOAuthGrantLastUsed :exec
-- Use is recorded at most once a minute: a token that makes many calls a minute
-- must not write a row on every request.
UPDATE oauth_grants
SET last_used_at = $2
WHERE id = $1
  AND (last_used_at IS NULL OR last_used_at <= $2::timestamptz - INTERVAL '1 minute');

-- name: RevokeOAuthGrantForUser :one
UPDATE oauth_grants
SET revoked_at = $3
WHERE id = $1
  AND user_id = $2
  AND revoked_at IS NULL
RETURNING *;

-- name: UpdateOAuthGrantScope :one
UPDATE oauth_grants
SET scope = $2
WHERE id = $1
  AND revoked_at IS NULL
RETURNING *;

-- name: RevokeOAuthGrant :exec
UPDATE oauth_grants
SET revoked_at = $2
WHERE id = $1
  AND revoked_at IS NULL;

-- name: RevokeOAuthTokensForGrant :exec
UPDATE oauth_access_tokens
SET revoked_at = $2
WHERE grant_id = $1
  AND revoked_at IS NULL;

-- name: RevokeOAuthRefreshTokensForGrant :exec
UPDATE oauth_refresh_tokens
SET revoked_at = $2
WHERE grant_id = $1
  AND revoked_at IS NULL;

-- name: CreateOAuthAccessToken :one
INSERT INTO oauth_access_tokens (
    id, grant_id, token_hash, created_at, expires_at, revoked_at
) VALUES (
    $1, $2, $3, $4, $5, $6
)
RETURNING *;

-- name: GetOAuthAccessTokenByHash :one
SELECT * FROM oauth_access_tokens WHERE token_hash = $1;

-- name: CreateOAuthRefreshToken :one
INSERT INTO oauth_refresh_tokens (
    id, grant_id, token_hash, created_at, expires_at, rotated_at, revoked_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7
)
RETURNING *;

-- name: GetOAuthRefreshTokenByHash :one
SELECT * FROM oauth_refresh_tokens WHERE token_hash = $1;

-- name: RotateOAuthRefreshToken :one
UPDATE oauth_refresh_tokens
SET rotated_at = $2
WHERE id = $1
  AND rotated_at IS NULL
  AND revoked_at IS NULL
RETURNING *;

-- name: CreateOAuthAuthorizationRequest :one
INSERT INTO oauth_authorization_requests (
    id, client_id, redirect_uri, code_challenge, scope, state, resource,
    expires_at, created_at, used_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10
)
RETURNING *;

-- name: GetOAuthAuthorizationRequestByID :one
SELECT * FROM oauth_authorization_requests WHERE id = $1;

-- name: MarkOAuthAuthorizationRequestUsed :one
UPDATE oauth_authorization_requests
SET used_at = $2
WHERE id = $1
  AND used_at IS NULL
RETURNING *;

-- name: CreateOAuthAuthorizationCode :one
INSERT INTO oauth_authorization_codes (
    id, request_id, grant_id, user_id, client_id, redirect_uri, code_challenge,
    scope, resource, code_hash, expires_at, created_at, used_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13
)
RETURNING *;

-- name: GetOAuthAuthorizationCodeByHash :one
SELECT * FROM oauth_authorization_codes WHERE code_hash = $1;

-- name: MarkOAuthAuthorizationCodeUsed :one
UPDATE oauth_authorization_codes
SET used_at = $2,
    grant_id = $3
WHERE id = $1
  AND used_at IS NULL
RETURNING *;

-- name: CreateOAuthDeviceAuthorization :one
INSERT INTO oauth_device_authorizations (
    id, client_id, device_code_hash, user_code, scope, resource, interval_seconds,
    expires_at, created_at, last_polled_at, user_id, approved_at, denied_at, consumed_at
) VALUES (
    $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
)
RETURNING *;

-- name: GetOAuthDeviceAuthorizationByDeviceCodeHash :one
SELECT * FROM oauth_device_authorizations WHERE device_code_hash = $1;

-- name: GetOAuthDeviceAuthorizationByUserCode :one
SELECT * FROM oauth_device_authorizations WHERE user_code = $1;

-- name: TouchOAuthDevicePoll :one
UPDATE oauth_device_authorizations
SET last_polled_at = $2,
    interval_seconds = $3
WHERE id = $1
RETURNING *;

-- name: ApproveOAuthDeviceAuthorization :one
UPDATE oauth_device_authorizations
SET user_id = $2,
    approved_at = $3
WHERE id = $1
  AND approved_at IS NULL
  AND denied_at IS NULL
  AND consumed_at IS NULL
RETURNING *;

-- name: DenyOAuthDeviceAuthorization :one
UPDATE oauth_device_authorizations
SET user_id = $2,
    denied_at = $3
WHERE id = $1
  AND approved_at IS NULL
  AND denied_at IS NULL
  AND consumed_at IS NULL
RETURNING *;

-- name: ConsumeOAuthDeviceAuthorization :one
UPDATE oauth_device_authorizations
SET consumed_at = $2
WHERE id = $1
  AND consumed_at IS NULL
RETURNING *;

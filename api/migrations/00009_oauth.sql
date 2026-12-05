-- +goose Up
-- Agents authenticate with OAuth 2.1 access tokens instead of API keys, and
-- people approve them on the web consent page or by device code. Only hashes of
-- codes and tokens are stored.
DROP TABLE agent_claim_attempts;
DROP TABLE agent_registrations;
DROP TABLE api_keys;

-- A program that acts for a person. A registered client is created by RFC 7591
-- dynamic registration; a metadata-document client is named by the URL of its
-- document and cached here for the lifetime its Cache-Control allows.
CREATE TABLE oauth_clients (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    uri TEXT,
    logo_uri TEXT,
    redirect_uris TEXT[] NOT NULL DEFAULT '{}',
    grant_types TEXT[] NOT NULL DEFAULT '{}',
    software_id TEXT,
    software_version TEXT,
    issued_at TIMESTAMPTZ NOT NULL,
    metadata_expires_at TIMESTAMPTZ,
    CHECK (kind IN ('registered', 'metadata_document')),
    CHECK (char_length(name) BETWEEN 1 AND 100)
);
CREATE INDEX oauth_clients_metadata_expires_at_idx ON oauth_clients (metadata_expires_at)
    WHERE metadata_expires_at IS NOT NULL;

-- One approval: one person, one client, a scope set, and the token family
-- issued from it. Disconnecting revokes the grant and every token in it.
CREATE TABLE oauth_grants (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_id TEXT NOT NULL REFERENCES oauth_clients (id) ON DELETE CASCADE,
    scope TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX oauth_grants_user_id_created_at_idx ON oauth_grants (user_id, created_at DESC);

-- A parsed authorize request waiting for the person's decision.
CREATE TABLE oauth_authorization_requests (
    id UUID PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients (id) ON DELETE CASCADE,
    redirect_uri TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    scope TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT '',
    resource TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);
CREATE INDEX oauth_authorization_requests_expires_at_idx ON oauth_authorization_requests (expires_at);

-- The single-use code an approved request hands back. A code presented twice
-- revokes the grant it produced, so its grant outlives its use.
CREATE TABLE oauth_authorization_codes (
    id UUID PRIMARY KEY,
    request_id UUID NOT NULL REFERENCES oauth_authorization_requests (id) ON DELETE CASCADE,
    grant_id UUID REFERENCES oauth_grants (id) ON DELETE SET NULL,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    redirect_uri TEXT NOT NULL,
    code_challenge TEXT NOT NULL,
    scope TEXT NOT NULL,
    resource TEXT NOT NULL DEFAULT '',
    code_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ
);
CREATE INDEX oauth_authorization_codes_request_id_idx ON oauth_authorization_codes (request_id);

-- An RFC 8628 device authorization: what a browserless client polls for, and the
-- short code the person types on the /device page.
CREATE TABLE oauth_device_authorizations (
    id UUID PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients (id) ON DELETE CASCADE,
    device_code_hash TEXT NOT NULL UNIQUE,
    user_code TEXT NOT NULL UNIQUE,
    scope TEXT NOT NULL,
    resource TEXT NOT NULL DEFAULT '',
    interval_seconds INTEGER NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    last_polled_at TIMESTAMPTZ,
    user_id UUID REFERENCES users (id) ON DELETE CASCADE,
    approved_at TIMESTAMPTZ,
    denied_at TIMESTAMPTZ,
    consumed_at TIMESTAMPTZ,
    CHECK (interval_seconds > 0)
);
CREATE INDEX oauth_device_authorizations_expires_at_idx ON oauth_device_authorizations (expires_at);

CREATE TABLE oauth_access_tokens (
    id UUID PRIMARY KEY,
    grant_id UUID NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX oauth_access_tokens_grant_id_idx ON oauth_access_tokens (grant_id);

CREATE TABLE oauth_refresh_tokens (
    id UUID PRIMARY KEY,
    grant_id UUID NOT NULL REFERENCES oauth_grants (id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    rotated_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX oauth_refresh_tokens_grant_id_idx ON oauth_refresh_tokens (grant_id);

-- +goose Down
DROP TABLE oauth_refresh_tokens;
DROP TABLE oauth_access_tokens;
DROP TABLE oauth_device_authorizations;
DROP TABLE oauth_authorization_codes;
DROP TABLE oauth_grants;
DROP TABLE oauth_authorization_requests;
DROP TABLE oauth_clients;

CREATE TABLE api_keys (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
);
CREATE INDEX api_keys_user_id_created_at_idx ON api_keys (user_id, created_at DESC);

CREATE TABLE agent_registrations (
    id UUID PRIMARY KEY,
    registration_type TEXT NOT NULL,
    status TEXT NOT NULL,
    login_hint TEXT NOT NULL,
    claim_token_hash TEXT NOT NULL UNIQUE,
    claim_token_expires_at TIMESTAMPTZ NOT NULL,
    client_ip TEXT NOT NULL DEFAULT '',
    client_user_agent TEXT NOT NULL DEFAULT '',
    claimed_by_user_id UUID REFERENCES users (id) ON DELETE CASCADE,
    claimed_at TIMESTAMPTZ,
    credential_issued_at TIMESTAMPTZ,
    last_polled_at TIMESTAMPTZ,
    api_key_id UUID REFERENCES api_keys (id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (registration_type IN ('service_auth')),
    CHECK (status IN ('pending', 'claimed', 'issued'))
);
CREATE INDEX agent_registrations_status_expires_idx ON agent_registrations (status, claim_token_expires_at);

CREATE TABLE agent_claim_attempts (
    id UUID PRIMARY KEY,
    registration_id UUID NOT NULL REFERENCES agent_registrations (id) ON DELETE CASCADE,
    claim_attempt_token_hash TEXT NOT NULL UNIQUE,
    user_code_hash TEXT NOT NULL,
    failed_attempt_count INTEGER NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,
    CHECK (failed_attempt_count >= 0)
);
CREATE INDEX agent_claim_attempts_registration_id_idx ON agent_claim_attempts (registration_id);

-- +goose Up
-- A person who deletes their account may hold Sign in with Apple refresh tokens
-- that Apple must be told to revoke. Apple can be down while the deletion
-- commits, so the deletion queues the tokens in the same transaction and a
-- background worker retries until Apple accepts them.
CREATE TABLE apple_token_revocations (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    refresh_token TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TIMESTAMPTZ,
    UNIQUE (client_id, refresh_token)
);

CREATE INDEX apple_token_revocations_user_id_idx ON apple_token_revocations (user_id);
CREATE INDEX apple_token_revocations_created_at_idx ON apple_token_revocations (created_at);

-- +goose Down
DROP TABLE apple_token_revocations;

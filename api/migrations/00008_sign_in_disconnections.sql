-- +goose Up
-- A provider a person disconnects must not be linked back by the address its
-- identity proved: only a deliberate connect from Settings adds it again.
CREATE TABLE sign_in_disconnections (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    provider text NOT NULL,
    disconnected_at timestamptz NOT NULL,
    PRIMARY KEY (user_id, provider),
    CONSTRAINT sign_in_disconnections_provider_check
        CHECK (provider IN ('google', 'apple'))
);

-- +goose Down
DROP TABLE sign_in_disconnections;

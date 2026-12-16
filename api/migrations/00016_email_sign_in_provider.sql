-- +goose Up
ALTER TABLE sign_in_identities DROP CONSTRAINT sign_in_identities_provider_check;
ALTER TABLE sign_in_identities
    ADD CONSTRAINT sign_in_identities_provider_check
    CHECK (provider IN ('google', 'apple', 'review', 'email'));
ALTER TABLE sign_in_disconnections DROP CONSTRAINT sign_in_disconnections_provider_check;
ALTER TABLE sign_in_disconnections
    ADD CONSTRAINT sign_in_disconnections_provider_check
    CHECK (provider IN ('google', 'apple', 'email'));

-- +goose Down
DELETE FROM sign_in_identities WHERE provider = 'email';
DELETE FROM sign_in_disconnections WHERE provider = 'email';
ALTER TABLE sign_in_identities DROP CONSTRAINT sign_in_identities_provider_check;
ALTER TABLE sign_in_identities
    ADD CONSTRAINT sign_in_identities_provider_check
    CHECK (provider IN ('google', 'apple', 'review'));
ALTER TABLE sign_in_disconnections DROP CONSTRAINT sign_in_disconnections_provider_check;
ALTER TABLE sign_in_disconnections
    ADD CONSTRAINT sign_in_disconnections_provider_check
    CHECK (provider IN ('google', 'apple'));

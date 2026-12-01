-- +goose Up
-- The App Review sign-in is an identity like any other, so it is stored in the
-- same table and the provider check learns one more value.
ALTER TABLE sign_in_identities DROP CONSTRAINT sign_in_identities_provider_check;
ALTER TABLE sign_in_identities
    ADD CONSTRAINT sign_in_identities_provider_check
    CHECK (provider IN ('google', 'apple', 'review'));

-- +goose Down
DELETE FROM sign_in_identities WHERE provider = 'review';
ALTER TABLE sign_in_identities DROP CONSTRAINT sign_in_identities_provider_check;
ALTER TABLE sign_in_identities
    ADD CONSTRAINT sign_in_identities_provider_check
    CHECK (provider IN ('google', 'apple'));

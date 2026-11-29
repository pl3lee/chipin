-- +goose Up
-- A recorded move of one scope's balances into one currency: a group's members or
-- one direct friendship. group_id is set for a group scope and the person pair for
-- a direct scope. rates maps every converted-from currency to its decimal quote
-- into currency, quoted on rates_date. primary_expense_id is the leg the expense
-- lists show for the conversion.
CREATE TABLE currency_conversions (
    id UUID PRIMARY KEY,
    group_id UUID REFERENCES groups (id) ON DELETE CASCADE,
    person_low_id UUID REFERENCES users (id) ON DELETE CASCADE,
    person_high_id UUID REFERENCES users (id) ON DELETE CASCADE,
    currency TEXT NOT NULL,
    rates JSONB NOT NULL DEFAULT '{}'::jsonb,
    rates_date TEXT NOT NULL,
    legs JSONB NOT NULL DEFAULT '[]'::jsonb,
    primary_expense_id UUID REFERENCES expenses (id) ON DELETE SET NULL,
    created_by_user_id UUID NOT NULL REFERENCES users (id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    deleted_at TIMESTAMPTZ,
    CHECK (currency ~ '^[A-Z]{3}$'),
    CHECK (rates_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
    CHECK ((group_id IS NOT NULL) <> (person_low_id IS NOT NULL)),
    CHECK ((person_low_id IS NULL) = (person_high_id IS NULL)),
    CHECK (person_low_id IS NULL OR person_low_id < person_high_id)
);

-- kind 'conversion': one zero-sum leg per converted-from currency plus one leg in
-- the target currency, linked through conversion_id. Like a payment, a leg moves
-- balances but is not spending.
ALTER TABLE expenses DROP CONSTRAINT expenses_kind_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_kind_check
    CHECK (kind IN ('expense', 'payment', 'conversion'));
ALTER TABLE expenses ADD COLUMN conversion_id UUID REFERENCES currency_conversions (id) ON DELETE CASCADE;
CREATE INDEX expenses_conversion_id_idx ON expenses (conversion_id) WHERE conversion_id IS NOT NULL;

-- +goose Down
ALTER TABLE expenses DROP COLUMN conversion_id;
UPDATE expenses SET kind = 'payment' WHERE kind = 'conversion';
ALTER TABLE expenses DROP CONSTRAINT expenses_kind_check;
ALTER TABLE expenses ADD CONSTRAINT expenses_kind_check CHECK (kind IN ('expense', 'payment'));
DROP TABLE currency_conversions;

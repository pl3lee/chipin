-- name: LockConversionScope :exec
-- Serializes conversions of one scope so two of them cannot both move the same
-- balances. The lock is held until the transaction ends.
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(scope_key)::text, 0));

-- name: CreateConversion :one
INSERT INTO currency_conversions (
    id,
    group_id,
    person_low_id,
    person_high_id,
    currency,
    rates,
    rates_date,
    legs,
    created_by_user_id,
    created_at
) VALUES (
    sqlc.arg(id),
    sqlc.narg(group_id),
    sqlc.narg(person_low_id),
    sqlc.narg(person_high_id),
    sqlc.arg(currency),
    sqlc.arg(rates),
    sqlc.arg(rates_date),
    sqlc.arg(legs),
    sqlc.arg(created_by_user_id),
    sqlc.arg(created_at)
)
RETURNING *;

-- name: GetConversion :one
SELECT * FROM currency_conversions WHERE id = sqlc.arg(id);

-- name: SetConversionPrimaryExpense :exec
UPDATE currency_conversions
SET primary_expense_id = sqlc.arg(primary_expense_id)
WHERE id = sqlc.arg(id);

-- name: SetConversionDeleted :one
UPDATE currency_conversions
SET deleted_at = sqlc.narg(deleted_at)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetConversionExpenseDeleted :exec
UPDATE expenses
SET deleted_at = sqlc.narg(deleted_at),
    updated_at = sqlc.arg(updated_at)
WHERE conversion_id = sqlc.arg(conversion_id);

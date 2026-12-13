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
    rate_dates,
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
    sqlc.narg(rate_dates),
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

-- name: DeleteClaimedConversions :exec
-- A conversion between a placeholder and the claimer would name one person
-- twice, so it goes with the merge. Its legs net to zero once the merge moves
-- both of their sides to the claimer, so dropping them leaves the ledger as it
-- was.
DELETE FROM currency_conversions
WHERE person_low_id = LEAST(sqlc.arg(placeholder_id)::uuid, sqlc.arg(claimer_id)::uuid)
  AND person_high_id = GREATEST(sqlc.arg(placeholder_id)::uuid, sqlc.arg(claimer_id)::uuid);

-- name: ReassignClaimedConversions :exec
-- A conversion between the placeholder and anyone else belongs to the claimer
-- afterwards, so the record and its undo stay with the balances it moved. Low
-- and high are recomputed to keep the pair in order.
UPDATE currency_conversions cc
SET person_low_id = LEAST(sqlc.arg(claimer_id)::uuid, moved.other_id),
    person_high_id = GREATEST(sqlc.arg(claimer_id)::uuid, moved.other_id)
FROM (
    SELECT c.id AS conversion_id,
           CASE
               WHEN c.person_low_id = sqlc.arg(placeholder_id)::uuid THEN c.person_high_id
               ELSE c.person_low_id
           END AS other_id
    FROM currency_conversions c
    WHERE (c.person_low_id = sqlc.arg(placeholder_id)::uuid
           OR c.person_high_id = sqlc.arg(placeholder_id)::uuid)
      AND c.person_low_id <> sqlc.arg(claimer_id)::uuid
      AND c.person_high_id <> sqlc.arg(claimer_id)::uuid
) moved
WHERE cc.id = moved.conversion_id;

-- name: ListConversionLegsForPerson :many
-- The legs snapshot names the people whose balances a conversion moved, so a
-- merge has to rename the placeholder there too.
SELECT id, legs FROM currency_conversions
WHERE legs @> jsonb_build_array(jsonb_build_object('person_id', sqlc.arg(person_id)::text));

-- name: SetConversionLegs :exec
UPDATE currency_conversions
SET legs = sqlc.arg(legs)
WHERE id = sqlc.arg(id);

-- name: SetConversionExpenseDeleted :exec
UPDATE expenses
SET deleted_at = sqlc.narg(deleted_at),
    updated_at = sqlc.arg(updated_at)
WHERE conversion_id = sqlc.arg(conversion_id);

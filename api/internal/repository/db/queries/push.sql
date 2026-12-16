-- name: UpsertPushDevice :exec
INSERT INTO push_devices (token, user_id, platform, created_at, updated_at)
VALUES (sqlc.arg('token')::text, sqlc.arg('user_id')::uuid, sqlc.arg('platform')::text, sqlc.arg('now')::timestamptz, sqlc.arg('now')::timestamptz)
ON CONFLICT (token) DO UPDATE
SET user_id = EXCLUDED.user_id,
    platform = EXCLUDED.platform,
    updated_at = EXCLUDED.updated_at;

-- name: DeletePushDevice :exec
DELETE FROM push_devices
WHERE token = sqlc.arg('token')::text
  AND user_id = sqlc.arg('user_id')::uuid;

-- name: DeletePushDevices :exec
DELETE FROM push_devices
WHERE token = ANY(sqlc.arg('tokens')::text[]);

-- name: ListPushDevicesForUser :many
SELECT token, user_id, platform, created_at, updated_at
FROM push_devices
WHERE user_id = sqlc.arg('user_id')::uuid
ORDER BY created_at, token;

-- name: GetPushPreferences :one
SELECT push_expenses, push_payments, push_comments
FROM users
WHERE id = sqlc.arg('user_id')::uuid;

-- name: UpdatePushPreferences :one
UPDATE users
SET push_expenses = COALESCE(sqlc.narg('expenses')::boolean, push_expenses),
    push_payments = COALESCE(sqlc.narg('payments')::boolean, push_payments),
    push_comments = COALESCE(sqlc.narg('comments')::boolean, push_comments),
    updated_at = sqlc.arg('now')::timestamptz
WHERE id = sqlc.arg('user_id')::uuid
RETURNING push_expenses, push_payments, push_comments;

-- name: TryLockPushUser :one
SELECT pg_try_advisory_xact_lock(hashtextextended('push:' || sqlc.arg('user_id')::text, 0)) AS locked;

-- name: ListDuePushUsers :many
SELECT ar.user_id
FROM activity_recipients ar
JOIN activities a ON a.id = ar.activity_id
WHERE ar.push_state = 'pending'
GROUP BY ar.user_id
HAVING max(a.created_at) <= sqlc.arg('newest_before')::timestamptz
    OR min(a.created_at) <= sqlc.arg('oldest_before')::timestamptz
ORDER BY min(a.created_at), ar.user_id
LIMIT sqlc.arg('batch_size')::int;

-- name: LockPendingPushRows :many
SELECT
    ar.activity_id,
    a.kind,
    a.via_agent,
    a.actor_user_id,
    COALESCE(actor.name, '') AS actor_name,
    a.group_id,
    COALESCE(g.name, a.payload ->> 'group_name', '') AS group_name,
    a.expense_id,
    a.payload,
    COALESCE(e.description, a.payload ->> 'expense_description', '') AS expense_description,
    COALESCE(e.total_minor, (a.payload ->> 'total_minor')::bigint, 0) AS expense_total_minor,
    COALESCE(e.currency, a.payload ->> 'currency', '') AS expense_currency,
    recipient_payer.paid_minor,
    recipient_share.owed_minor,
    COALESCE(payment_payer.user_id, '00000000-0000-0000-0000-000000000000'::uuid) AS payment_payer_id,
    COALESCE(payment_payer.name, '') AS payment_payer_name,
    COALESCE(payment_receiver.user_id, '00000000-0000-0000-0000-000000000000'::uuid) AS payment_receiver_id,
    COALESCE(payment_receiver.name, '') AS payment_receiver_name,
    ar.read_at,
    a.created_at,
    (
        a.kind = 'comment_added'
        AND EXISTS (
            SELECT 1 FROM blocks b
            WHERE b.blocker_id = ar.user_id AND b.blocked_id = a.actor_user_id
        )
    ) AS recipient_blocked_actor
FROM activity_recipients ar
JOIN activities a ON a.id = ar.activity_id
LEFT JOIN users actor ON actor.id = a.actor_user_id
LEFT JOIN groups g ON g.id = a.group_id
LEFT JOIN expenses e ON e.id = a.expense_id
LEFT JOIN expense_payers recipient_payer
    ON recipient_payer.expense_id = a.expense_id AND recipient_payer.user_id = ar.user_id
LEFT JOIN expense_shares recipient_share
    ON recipient_share.expense_id = a.expense_id AND recipient_share.user_id = ar.user_id
LEFT JOIN LATERAL (
    SELECT p.user_id, u.name
    FROM expense_payers p
    JOIN users u ON u.id = p.user_id
    WHERE p.expense_id = a.expense_id
    ORDER BY p.paid_minor DESC, p.user_id
    LIMIT 1
) payment_payer ON TRUE
LEFT JOIN LATERAL (
    SELECT s.user_id, u.name
    FROM expense_shares s
    JOIN users u ON u.id = s.user_id
    WHERE s.expense_id = a.expense_id
    ORDER BY s.owed_minor DESC, s.user_id
    LIMIT 1
) payment_receiver ON TRUE
WHERE ar.user_id = sqlc.arg('user_id')::uuid
  AND ar.push_state = 'pending'
ORDER BY a.created_at, ar.activity_id
FOR UPDATE OF ar SKIP LOCKED;

-- name: MarkPushRows :exec
UPDATE activity_recipients
SET push_state = sqlc.arg('push_state')::text
WHERE user_id = sqlc.arg('user_id')::uuid
  AND activity_id = ANY(sqlc.arg('activity_ids')::uuid[]);

-- name: SkipStalePushRows :execrows
WITH stale AS (
    SELECT ar.activity_id, ar.user_id
    FROM activity_recipients ar
    JOIN activities a ON a.id = ar.activity_id
    WHERE ar.push_state = 'pending'
      AND a.created_at < sqlc.arg('older_than')::timestamptz
    ORDER BY a.created_at, ar.activity_id
    LIMIT sqlc.arg('batch_size')::int
    FOR UPDATE OF ar SKIP LOCKED
)
UPDATE activity_recipients ar
SET push_state = 'skipped'
FROM stale
WHERE ar.activity_id = stale.activity_id
  AND ar.user_id = stale.user_id;

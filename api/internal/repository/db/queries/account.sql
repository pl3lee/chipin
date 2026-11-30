-- name: LockAccount :exec
-- Holds the person row for the whole deletion so two deletes cannot interleave.
SELECT 1 FROM users WHERE id = sqlc.arg(id)::uuid FOR UPDATE;

-- name: MarkPersonDeleted :one
-- Turns a person into a deleted person: the row stays so shared records still
-- add up, but it keeps no identity (email, Google subject, avatar) and no
-- profile settings, and deleted_at stops it being treated as a placeholder.
UPDATE users
SET name = sqlc.arg(name)::text,
    email = NULL,
    google_subject = NULL,
    avatar_url = '',
    default_currency = sqlc.arg(default_currency)::text,
    deleted_at = sqlc.arg(deleted_at),
    updated_at = sqlc.arg(deleted_at)
WHERE id = sqlc.arg(id)::uuid
  AND deleted_at IS NULL
RETURNING id, email, google_subject, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at;

-- name: ListPrivateGroupIDs :many
-- Groups where the person is the only current member who is not a placeholder
-- or a deleted person: nobody else has a balance or a record in them, so they
-- go with the person.
SELECT gm.group_id
FROM group_members gm
WHERE gm.user_id = sqlc.arg(user_id)::uuid
  AND gm.removed_at IS NULL
  AND NOT EXISTS (
      SELECT 1
      FROM group_members other
      JOIN users u ON u.id = other.user_id
      WHERE other.group_id = gm.group_id
        AND other.removed_at IS NULL
        AND other.user_id <> sqlc.arg(user_id)::uuid
        AND u.google_subject IS NOT NULL
        AND u.deleted_at IS NULL
  );

-- name: ListReceiptPathsForGroups :many
SELECT receipt_path
FROM expenses
WHERE group_id = ANY(sqlc.arg(group_ids)::uuid[])
  AND receipt_path IS NOT NULL;

-- name: DeleteGroups :exec
DELETE FROM groups
WHERE id = ANY(sqlc.arg(group_ids)::uuid[]);

-- name: DeleteRecurringSchedulesForUser :exec
-- The expenses a schedule already created stay; only the schedule that would
-- create more goes.
DELETE FROM recurring_schedules
WHERE created_by_user_id = sqlc.arg(user_id)::uuid;

-- name: DeleteActivityRecipientsForUser :exec
DELETE FROM activity_recipients
WHERE user_id = sqlc.arg(user_id)::uuid;

-- name: DeleteAgentRegistrationsForUser :exec
DELETE FROM agent_registrations
WHERE claimed_by_user_id = sqlc.arg(user_id)::uuid;

-- name: DeleteAPIKeysForUser :exec
DELETE FROM api_keys
WHERE user_id = sqlc.arg(user_id)::uuid;

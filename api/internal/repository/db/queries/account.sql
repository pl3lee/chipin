-- name: LockAccount :one
-- Holds the person row for the whole deletion so two deletes cannot interleave.
SELECT id FROM users WHERE id = sqlc.arg(id)::uuid FOR UPDATE;

-- name: LockMemberGroups :many
-- Locks the groups the person is in, in one order, so a join or an add waits for
-- the deletion: whoever gets the lock first decides whether the group is empty.
SELECT g.id
FROM groups g
JOIN group_members gm ON gm.group_id = g.id
WHERE gm.user_id = sqlc.arg(user_id)::uuid
  AND gm.removed_at IS NULL
ORDER BY g.id
FOR UPDATE OF g;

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
-- Groups where nobody else has anything: no other person who signed in is or
-- ever was a member, and no such person is on a record in the group. Those go
-- with the person; a group someone else shared stays, with Deleted user in it.
SELECT gm.group_id
FROM group_members gm
WHERE gm.user_id = sqlc.arg(user_id)::uuid
  AND NOT EXISTS (
      SELECT 1
      FROM group_members other
      JOIN users u ON u.id = other.user_id
      WHERE other.group_id = gm.group_id
        AND other.user_id <> sqlc.arg(user_id)::uuid
        AND u.google_subject IS NOT NULL
        AND u.deleted_at IS NULL
  )
  AND NOT EXISTS (
      SELECT 1
      FROM expenses e
      WHERE e.group_id = gm.group_id
        AND (
            EXISTS (
                SELECT 1
                FROM expense_payers p
                JOIN users u ON u.id = p.user_id
                WHERE p.expense_id = e.id
                  AND p.user_id <> sqlc.arg(user_id)::uuid
                  AND u.google_subject IS NOT NULL
                  AND u.deleted_at IS NULL
            )
            OR EXISTS (
                SELECT 1
                FROM expense_shares s
                JOIN users u ON u.id = s.user_id
                WHERE s.expense_id = e.id
                  AND s.user_id <> sqlc.arg(user_id)::uuid
                  AND u.google_subject IS NOT NULL
                  AND u.deleted_at IS NULL
            )
            OR EXISTS (
                SELECT 1
                FROM expense_item_assignees a
                JOIN expense_items i ON i.id = a.item_id
                JOIN users u ON u.id = a.user_id
                WHERE i.expense_id = e.id
                  AND a.user_id <> sqlc.arg(user_id)::uuid
                  AND u.google_subject IS NOT NULL
                  AND u.deleted_at IS NULL
            )
            OR EXISTS (
                SELECT 1
                FROM expense_comments c
                JOIN users u ON u.id = c.user_id
                WHERE c.expense_id = e.id
                  AND c.user_id <> sqlc.arg(user_id)::uuid
                  AND u.google_subject IS NOT NULL
                  AND u.deleted_at IS NULL
            )
        )
  );

-- name: ScrubActivitySubjectName :exec
-- The feed reads the subject's name from users, but rows written before this
-- change carry a copy in the payload. Drop the copy so the old name is gone from
-- the database and not only from the responses.
UPDATE activities
SET payload = payload - 'subject_person_name'
WHERE payload ->> 'subject_person_id' = sqlc.arg(user_id)::text;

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

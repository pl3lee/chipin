-- name: LedgerListEntriesByGroup :many
SELECT id, group_id, kind, category, currency, expense_date
FROM expenses
WHERE deleted_at IS NULL
  AND group_id = sqlc.arg(group_id)::uuid
ORDER BY expense_date, id;

-- name: LedgerListEntriesForPerson :many
-- Group entries of groups the person is a current member of, plus their own
-- direct entries (where they are a payer or a participant).
SELECT e.id, e.group_id, e.kind, e.category, e.currency, e.expense_date
FROM expenses e
WHERE e.deleted_at IS NULL
  AND (
    (
      e.group_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM group_members gm
        WHERE gm.group_id = e.group_id
          AND gm.user_id = sqlc.arg(person_id)::uuid
          AND gm.removed_at IS NULL
      )
    )
    OR (
      e.group_id IS NULL
      AND (
        EXISTS (
          SELECT 1 FROM expense_payers p
          WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(person_id)::uuid
        )
        OR EXISTS (
          SELECT 1 FROM expense_shares s
          WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(person_id)::uuid
        )
      )
    )
  )
ORDER BY e.expense_date, e.id;

-- name: LedgerListEntryPayers :many
SELECT expense_id, user_id, paid_minor
FROM expense_payers
WHERE expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY expense_id, user_id;

-- name: LedgerListEntryShares :many
SELECT expense_id, user_id, owed_minor
FROM expense_shares
WHERE expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY expense_id, user_id;

-- name: LedgerGetGroup :one
SELECT id, name, default_currency, simplify_debts
FROM groups
WHERE id = sqlc.arg(group_id)::uuid;

-- name: LedgerListGroupsForPerson :many
SELECT g.id, g.name, g.default_currency, g.simplify_debts
FROM groups g
JOIN group_members gm ON gm.group_id = g.id
WHERE gm.user_id = sqlc.arg(person_id)::uuid
  AND gm.removed_at IS NULL
ORDER BY g.name, g.id;

-- name: LedgerListGroupMembers :many
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at
FROM users u
JOIN group_members gm ON gm.user_id = u.id
WHERE gm.group_id = sqlc.arg(group_id)::uuid
  AND gm.removed_at IS NULL
ORDER BY u.name, u.id;

-- name: LedgerListFriends :many
SELECT u.id, u.email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS has_identity, u.name, u.avatar_url, u.default_currency,
       u.created_by_user_id, u.created_at, u.updated_at, u.deleted_at
FROM friendships f
JOIN users u ON u.id = CASE
  WHEN f.user_low_id = sqlc.arg(person_id)::uuid THEN f.user_high_id
  ELSE f.user_low_id
END
WHERE f.user_low_id = sqlc.arg(person_id)::uuid
   OR f.user_high_id = sqlc.arg(person_id)::uuid
ORDER BY u.name, u.id;

-- name: LedgerGetPerson :one
SELECT id, email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id) AS has_identity, name, avatar_url, default_currency,
       created_by_user_id, created_at, updated_at, deleted_at
FROM users
WHERE id = sqlc.arg(person_id)::uuid;

-- name: LedgerListPersonsByIDs :many
SELECT id, email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id) AS has_identity, name, avatar_url, default_currency,
       created_by_user_id, created_at, updated_at, deleted_at
FROM users
WHERE id = ANY(sqlc.arg(person_ids)::uuid[])
ORDER BY name, id;

-- name: LedgerListExpenseRecords :many
SELECT e.id, e.group_id, COALESCE(g.name, '') AS group_name, e.kind, e.description,
       e.category, e.currency, e.total_minor, e.expense_date, e.notes, e.split_method,
       e.extras_minor, e.receipt_path, COALESCE(own.id, e.recurring_schedule_id) AS recurring_schedule_id,
       COALESCE(own.frequency, 'none') AS repeat_frequency,
       e.created_by_user_id, e.updated_by_user_id, e.created_at, e.updated_at, e.deleted_at,
       (
         SELECT COUNT(*)
         FROM expense_comments c
         WHERE c.expense_id = e.id AND c.deleted_at IS NULL
           AND NOT EXISTS (
               SELECT 1 FROM blocks b
               WHERE b.blocker_id = sqlc.arg(user_id)::uuid AND b.blocked_id = c.user_id
           )
       ) AS comment_count
FROM expenses e
LEFT JOIN groups g ON g.id = e.group_id
LEFT JOIN recurring_schedules own ON own.template_expense_id = e.id AND own.stopped_at IS NULL
WHERE e.id = ANY(sqlc.arg(expense_ids)::uuid[]);

-- name: LedgerListExpenseRecordPayers :many
SELECT expense_id, user_id, paid_minor
FROM expense_payers
WHERE expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY expense_id, user_id;

-- name: LedgerListExpenseRecordShares :many
SELECT expense_id, user_id, owed_minor, input_value
FROM expense_shares
WHERE expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY expense_id, user_id;

-- name: LedgerListExpenseRecordItems :many
SELECT id, expense_id, position, name, amount_minor
FROM expense_items
WHERE expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY expense_id, position;

-- name: LedgerListExpenseItemAssignees :many
SELECT a.item_id, a.user_id
FROM expense_item_assignees a
JOIN expense_items i ON i.id = a.item_id
WHERE i.expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY a.item_id, a.user_id;

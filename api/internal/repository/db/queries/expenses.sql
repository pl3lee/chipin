-- name: CreateExpense :one
INSERT INTO expenses (
    id,
    group_id,
    kind,
    description,
    category,
    currency,
    total_minor,
    split_method,
    extras_minor,
    let_people_claim_items,
    expense_date,
    notes,
    recurring_schedule_id,
    conversion_id,
    created_by_user_id,
    updated_by_user_id,
    created_at,
    updated_at
) VALUES (
    sqlc.arg(id),
    sqlc.arg(group_id),
    sqlc.arg(kind),
    sqlc.arg(description),
    sqlc.arg(category),
    sqlc.arg(currency),
    sqlc.arg(total_minor),
    sqlc.arg(split_method),
    sqlc.arg(extras_minor),
    sqlc.arg(let_people_claim_items),
    sqlc.arg(expense_date),
    sqlc.arg(notes),
    sqlc.arg(recurring_schedule_id),
    sqlc.arg(conversion_id),
    sqlc.arg(created_by_user_id),
    sqlc.arg(updated_by_user_id),
    sqlc.arg(created_at),
    sqlc.arg(updated_at)
)
RETURNING *;

-- name: UpdateExpense :one
UPDATE expenses
SET group_id = sqlc.arg(group_id),
    description = sqlc.arg(description),
    category = sqlc.arg(category),
    currency = sqlc.arg(currency),
    total_minor = sqlc.arg(total_minor),
    split_method = sqlc.arg(split_method),
    extras_minor = sqlc.arg(extras_minor),
    let_people_claim_items = sqlc.arg(let_people_claim_items),
    expense_date = sqlc.arg(expense_date),
    notes = sqlc.arg(notes),
    updated_by_user_id = sqlc.arg(updated_by_user_id),
    updated_at = GREATEST(sqlc.arg(updated_at)::timestamptz, updated_at + interval '1 microsecond')
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetExpenseRecurringSchedule :exec
UPDATE expenses
SET recurring_schedule_id = sqlc.arg(recurring_schedule_id)
WHERE id = sqlc.arg(id);

-- name: SetExpenseDeleted :one
UPDATE expenses
SET deleted_at = sqlc.arg(deleted_at),
    updated_by_user_id = sqlc.arg(updated_by_user_id),
    updated_at = GREATEST(sqlc.arg(updated_at)::timestamptz, updated_at + interval '1 microsecond')
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetExpenseReceipt :one
-- The attachment is not part of the editable ledger state, so a receipt write
-- leaves updated_by_user_id and updated_at, the version Undo compares, alone.
UPDATE expenses
SET receipt_path = sqlc.arg(receipt_path),
    receipt_content_type = sqlc.arg(receipt_content_type)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: GetExpenseRow :one
SELECT * FROM expenses WHERE id = $1;

-- name: LockExpenseRow :one
SELECT * FROM expenses WHERE id = $1 FOR UPDATE;

-- name: ExpenseRepeat :one
SELECT COALESCE((
    SELECT schedule.frequency
    FROM recurring_schedules schedule
    WHERE schedule.template_expense_id = expenses.id
      AND schedule.stopped_at IS NULL
    LIMIT 1
), 'none')::text AS repeat
FROM expenses
WHERE expenses.id = sqlc.arg(expense_id);

-- name: TouchExpense :exec
-- Every ledger write moves updated_at strictly past the value it replaces, so
-- one stored timestamp names one committed state: a write that proposes an
-- earlier or equal time still lands one microsecond later.
UPDATE expenses
SET updated_by_user_id = sqlc.arg(updated_by_user_id),
    updated_at = GREATEST(sqlc.arg(updated_at)::timestamptz, updated_at + interval '1 microsecond')
WHERE id = sqlc.arg(id);

-- name: DeleteExpensePayers :exec
DELETE FROM expense_payers WHERE expense_id = $1;

-- name: CreateExpensePayer :exec
INSERT INTO expense_payers (expense_id, user_id, paid_minor)
VALUES ($1, $2, $3);

-- name: DeleteExpenseShares :exec
DELETE FROM expense_shares WHERE expense_id = $1;

-- name: CreateExpenseShare :exec
INSERT INTO expense_shares (expense_id, user_id, owed_minor, input_value)
VALUES (
    $1,
    $2,
    $3,
    NULLIF(sqlc.arg(input_value)::text, '')::numeric
);

-- name: DeleteExpenseItems :exec
DELETE FROM expense_items WHERE expense_id = $1;

-- name: CreateExpenseItem :exec
INSERT INTO expense_items (id, expense_id, position, name, amount_minor)
VALUES ($1, $2, $3, $4, $5);

-- name: CreateExpenseItemAssignee :exec
INSERT INTO expense_item_assignees (item_id, user_id)
VALUES ($1, $2)
ON CONFLICT DO NOTHING;

-- name: DeleteExpenseItemAssignee :exec
DELETE FROM expense_item_assignees WHERE item_id = $1 AND user_id = $2;

-- name: ConfirmExpenseItemClaims :exec
INSERT INTO expense_item_claim_confirmations (expense_id, user_id) VALUES ($1, $2)
ON CONFLICT DO NOTHING;

-- name: DeleteExpenseItemClaimConfirmation :exec
DELETE FROM expense_item_claim_confirmations WHERE expense_id = $1 AND user_id = $2;

-- name: DeleteExpenseItemClaimConfirmations :exec
DELETE FROM expense_item_claim_confirmations WHERE expense_id = $1;

-- name: ListExpensePayersByExpenseIDs :many
SELECT
    p.expense_id,
    p.paid_minor,
    u.id AS person_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS person_has_identity,
    u.email AS person_email,
    u.name AS person_name,
    u.avatar_url AS person_avatar_url,
    u.default_currency AS person_default_currency,
    u.created_by_user_id AS person_created_by_user_id,
    u.created_at AS person_created_at,
    u.updated_at AS person_updated_at,
    u.deleted_at AS person_deleted_at
FROM expense_payers p
JOIN users u ON u.id = p.user_id
WHERE p.expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY p.expense_id, u.id;

-- name: ListExpenseSharesByExpenseIDs :many
SELECT
    s.expense_id,
    s.owed_minor,
    s.input_value,
    u.id AS person_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS person_has_identity,
    u.email AS person_email,
    u.name AS person_name,
    u.avatar_url AS person_avatar_url,
    u.default_currency AS person_default_currency,
    u.created_by_user_id AS person_created_by_user_id,
    u.created_at AS person_created_at,
    u.updated_at AS person_updated_at,
    u.deleted_at AS person_deleted_at
FROM expense_shares s
JOIN users u ON u.id = s.user_id
WHERE s.expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY s.expense_id, u.id;

-- name: ListExpenseItemsByExpenseIDs :many
SELECT id, expense_id, position, name, amount_minor
FROM expense_items
WHERE expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY expense_id, position;

-- name: ListExpenseItemAssigneesByExpenseIDs :many
SELECT
    i.expense_id,
    i.id AS item_id,
    u.id AS person_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS person_has_identity,
    u.email AS person_email,
    u.name AS person_name,
    u.avatar_url AS person_avatar_url,
    u.default_currency AS person_default_currency,
    u.created_by_user_id AS person_created_by_user_id,
    u.created_at AS person_created_at,
    u.updated_at AS person_updated_at,
    u.deleted_at AS person_deleted_at
FROM expense_item_assignees a
JOIN expense_items i ON i.id = a.item_id
JOIN users u ON u.id = a.user_id
WHERE i.expense_id = ANY(sqlc.arg(expense_ids)::uuid[])
ORDER BY i.expense_id, i.position, u.id;

-- name: ListExpenseRowsForActorByIDs :many
SELECT
    e.id,
    e.group_id,
    e.kind,
    e.description,
    e.category,
    e.currency,
    e.total_minor,
    e.split_method,
    e.extras_minor,
    e.let_people_claim_items,
    (e.let_people_claim_items AND e.deleted_at IS NULL AND confirmation.user_id IS NULL
        AND EXISTS (
            SELECT 1 FROM expense_items i
            WHERE i.expense_id = e.id
              AND NOT EXISTS (SELECT 1 FROM expense_item_assignees a WHERE a.item_id = i.id)
        ))::boolean AS needs_item_claim_confirmation,
    e.expense_date,
    e.notes,
    e.receipt_path,
    e.receipt_content_type,
    COALESCE(schedule.id, e.recurring_schedule_id) AS recurring_schedule_id,
    COALESCE(schedule.frequency, 'none') AS repeat,
    e.created_by_user_id,
    e.updated_by_user_id,
    e.created_at,
    e.updated_at,
    e.deleted_at,
    e.conversion_id,
    COALESCE(cc.rates_date, '')::text AS rates_date,
    COALESCE(g.name, '') AS group_name,
    (
        SELECT COUNT(*)
        FROM expense_comments c
        WHERE c.expense_id = e.id AND c.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM blocks b
              WHERE b.blocker_id = sqlc.arg(actor_user_id)::uuid AND b.blocked_id = c.user_id
          )
    )::bigint AS comment_count,
    (
        COALESCE((
            SELECT SUM(p.paid_minor) FROM expense_payers p
            WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(actor_user_id)
        ), 0)
        - COALESCE((
            SELECT SUM(s.owed_minor) FROM expense_shares s
            WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(actor_user_id)
        ), 0)
    )::bigint AS my_effect_minor
FROM expenses e
LEFT JOIN expense_item_claim_confirmations confirmation
    ON confirmation.expense_id = e.id AND confirmation.user_id = sqlc.arg(actor_user_id)
LEFT JOIN groups g ON g.id = e.group_id
LEFT JOIN currency_conversions cc ON cc.id = e.conversion_id
LEFT JOIN recurring_schedules schedule
    ON schedule.template_expense_id = e.id AND schedule.stopped_at IS NULL
WHERE e.id = ANY(sqlc.arg(expense_ids)::uuid[])
  AND e.deleted_at IS NULL
  AND (
      (
          e.group_id IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM group_members gm
              WHERE gm.group_id = e.group_id
                AND gm.user_id = sqlc.arg(actor_user_id)
                AND gm.removed_at IS NULL
          )
      )
      OR (
          e.group_id IS NULL
          AND (
              EXISTS (
                  SELECT 1 FROM expense_payers p
                  WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(actor_user_id)
              )
              OR EXISTS (
                  SELECT 1 FROM expense_shares s
                  WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(actor_user_id)
              )
          )
      )
  )
ORDER BY e.expense_date DESC, e.created_at DESC, e.id DESC;

-- name: GetExpenseForActor :one
SELECT
    e.id,
    e.group_id,
    e.kind,
    e.description,
    e.category,
    e.currency,
    e.total_minor,
    e.split_method,
    e.extras_minor,
    e.let_people_claim_items,
    (e.let_people_claim_items AND e.deleted_at IS NULL AND confirmation.user_id IS NULL
        AND EXISTS (
            SELECT 1 FROM expense_items i
            WHERE i.expense_id = e.id
              AND NOT EXISTS (SELECT 1 FROM expense_item_assignees a WHERE a.item_id = i.id)
        ))::boolean AS needs_item_claim_confirmation,
    e.expense_date,
    e.notes,
    e.receipt_path,
    e.receipt_content_type,
    COALESCE(schedule.id, e.recurring_schedule_id) AS recurring_schedule_id,
    COALESCE(schedule.frequency, 'none') AS repeat,
    e.created_by_user_id,
    e.updated_by_user_id,
    e.created_at,
    e.updated_at,
    e.deleted_at,
    e.conversion_id,
    COALESCE(cc.rates_date, '')::text AS rates_date,
    COALESCE(g.name, '') AS group_name,
    (
        SELECT COUNT(*)
        FROM expense_comments c
        WHERE c.expense_id = e.id AND c.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM blocks b
              WHERE b.blocker_id = sqlc.arg(actor_user_id)::uuid AND b.blocked_id = c.user_id
          )
    )::bigint AS comment_count,
    (
        COALESCE((
            SELECT SUM(p.paid_minor) FROM expense_payers p
            WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(actor_user_id)
        ), 0)
        - COALESCE((
            SELECT SUM(s.owed_minor) FROM expense_shares s
            WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(actor_user_id)
        ), 0)
    )::bigint AS my_effect_minor
FROM expenses e
LEFT JOIN expense_item_claim_confirmations confirmation
    ON confirmation.expense_id = e.id AND confirmation.user_id = sqlc.arg(actor_user_id)
LEFT JOIN groups g ON g.id = e.group_id
LEFT JOIN currency_conversions cc ON cc.id = e.conversion_id
LEFT JOIN recurring_schedules schedule
    ON schedule.template_expense_id = e.id AND schedule.stopped_at IS NULL
WHERE e.id = sqlc.arg(expense_id)
  AND (sqlc.arg(include_deleted)::boolean OR e.deleted_at IS NULL)
  AND (
      (
          e.group_id IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM group_members gm
              WHERE gm.group_id = e.group_id
                AND gm.user_id = sqlc.arg(actor_user_id)
                AND gm.removed_at IS NULL
          )
      )
      OR (
          e.group_id IS NULL
          AND (
              EXISTS (
                  SELECT 1 FROM expense_payers p
                  WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(actor_user_id)
              )
              OR EXISTS (
                  SELECT 1 FROM expense_shares s
                  WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(actor_user_id)
              )
          )
      )
  );

-- name: ListExpenses :many
SELECT
    e.id,
    e.group_id,
    e.kind,
    e.description,
    e.category,
    e.currency,
    e.total_minor,
    e.split_method,
    e.extras_minor,
    e.let_people_claim_items,
    claim_status.pending::boolean AS needs_item_claim_confirmation,
    e.expense_date,
    e.notes,
    e.receipt_path,
    e.receipt_content_type,
    COALESCE(schedule.id, e.recurring_schedule_id) AS recurring_schedule_id,
    COALESCE(schedule.frequency, 'none') AS repeat,
    e.created_by_user_id,
    e.updated_by_user_id,
    e.created_at,
    e.updated_at,
    e.deleted_at,
    e.conversion_id,
    COALESCE(cc.rates_date, '')::text AS rates_date,
    COALESCE(g.name, '') AS group_name,
    (
        SELECT COUNT(*)
        FROM expense_comments c
        WHERE c.expense_id = e.id AND c.deleted_at IS NULL
          AND NOT EXISTS (
              SELECT 1 FROM blocks b
              WHERE b.blocker_id = sqlc.arg(actor_user_id)::uuid AND b.blocked_id = c.user_id
          )
    )::bigint AS comment_count,
    (
        COALESCE((
            SELECT SUM(p.paid_minor) FROM expense_payers p
            WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(actor_user_id)
        ), 0)
        - COALESCE((
            SELECT SUM(s.owed_minor) FROM expense_shares s
            WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(actor_user_id)
        ), 0)
    )::bigint AS my_effect_minor
FROM expenses e
LEFT JOIN expense_item_claim_confirmations confirmation
    ON confirmation.expense_id = e.id AND confirmation.user_id = sqlc.arg(actor_user_id)
CROSS JOIN LATERAL (
    SELECT (e.let_people_claim_items AND e.deleted_at IS NULL AND confirmation.user_id IS NULL
        AND EXISTS (
            SELECT 1 FROM expense_items i
            WHERE i.expense_id = e.id
              AND NOT EXISTS (SELECT 1 FROM expense_item_assignees a WHERE a.item_id = i.id)
        )) AS pending
) claim_status
LEFT JOIN groups g ON g.id = e.group_id
LEFT JOIN currency_conversions cc ON cc.id = e.conversion_id
LEFT JOIN recurring_schedules schedule
    ON schedule.template_expense_id = e.id AND schedule.stopped_at IS NULL
WHERE (sqlc.arg(include_deleted)::boolean OR e.deleted_at IS NULL)
  AND (
      (
          e.group_id IS NOT NULL
          AND EXISTS (
              SELECT 1 FROM group_members gm
              WHERE gm.group_id = e.group_id
                AND gm.user_id = sqlc.arg(actor_user_id)
                AND gm.removed_at IS NULL
          )
      )
      OR (
          e.group_id IS NULL
          AND (
              EXISTS (
                  SELECT 1 FROM expense_payers p
                  WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(actor_user_id)
              )
              OR EXISTS (
                  SELECT 1 FROM expense_shares s
                  WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(actor_user_id)
              )
          )
      )
  )
  AND (NOT sqlc.arg(group_id_applied)::boolean OR e.group_id = sqlc.arg(group_id)::uuid)
  AND (
      NOT sqlc.arg(person_id_applied)::boolean
      OR EXISTS (
          SELECT 1 FROM expense_payers p
          WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(person_id)::uuid
      )
      OR EXISTS (
          SELECT 1 FROM expense_shares s
          WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(person_id)::uuid
      )
      -- A conversion matches on any of its legs, not only the primary row the
      -- list collapses to.
      OR (
          e.conversion_id IS NOT NULL
          AND (
              EXISTS (
                  SELECT 1
                  FROM expenses leg
                  JOIN expense_payers leg_payer ON leg_payer.expense_id = leg.id
                  WHERE leg.conversion_id = e.conversion_id
                    AND leg_payer.user_id = sqlc.arg(person_id)::uuid
              )
              OR EXISTS (
                  SELECT 1
                  FROM expenses leg
                  JOIN expense_shares leg_share ON leg_share.expense_id = leg.id
                  WHERE leg.conversion_id = e.conversion_id
                    AND leg_share.user_id = sqlc.arg(person_id)::uuid
              )
          )
      )
  )
  AND (
      NOT sqlc.arg(search_applied)::boolean
      OR e.description ILIKE '%' || sqlc.arg(search_text)::text || '%'
      OR e.notes ILIKE '%' || sqlc.arg(search_text)::text || '%'
  )
  AND (
      sqlc.arg(include_conversion_legs)::boolean
      OR e.conversion_id IS NULL
      OR e.id = cc.primary_expense_id
  )
  AND (NOT sqlc.arg(category_applied)::boolean OR e.category = sqlc.arg(category)::text)
  AND (NOT sqlc.arg(kind_applied)::boolean OR e.kind = sqlc.arg(kind)::text)
  AND (NOT sqlc.arg(from_date_applied)::boolean OR e.expense_date >= sqlc.arg(from_date)::date)
  AND (NOT sqlc.arg(to_date_applied)::boolean OR e.expense_date <= sqlc.arg(to_date)::date)
  AND (
      NOT sqlc.arg(cursor_applied)::boolean
      OR ((sqlc.arg(prioritize_item_claims)::boolean AND claim_status.pending), e.expense_date, e.created_at, e.id)
        < ((sqlc.arg(prioritize_item_claims)::boolean AND sqlc.arg(cursor_pending_item_claims)::boolean),
           sqlc.arg(cursor_date)::date, sqlc.arg(cursor_created_at)::timestamptz, sqlc.arg(cursor_id)::uuid)
  )
ORDER BY (sqlc.arg(prioritize_item_claims)::boolean AND claim_status.pending) DESC,
         e.expense_date DESC, e.created_at DESC, e.id DESC
LIMIT sqlc.arg(limit_count);

-- name: CreateExpenseComment :exec
INSERT INTO expense_comments (id, expense_id, user_id, body, created_at)
VALUES ($1, $2, $3, $4, $5);

-- name: ListExpenseComments :many
SELECT
    c.id,
    c.expense_id,
    c.body,
    c.created_at,
    c.deleted_at,
    u.id AS person_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS person_has_identity,
    u.email AS person_email,
    u.name AS person_name,
    u.avatar_url AS person_avatar_url,
    u.default_currency AS person_default_currency,
    u.created_by_user_id AS person_created_by_user_id,
    u.created_at AS person_created_at,
    u.updated_at AS person_updated_at,
    u.deleted_at AS person_deleted_at
FROM expense_comments c
JOIN users u ON u.id = c.user_id
WHERE c.expense_id = sqlc.arg(expense_id)::uuid
  AND c.deleted_at IS NULL
  AND NOT EXISTS (
      SELECT 1 FROM blocks b
      WHERE b.blocker_id = sqlc.arg(user_id)::uuid AND b.blocked_id = c.user_id
  )
ORDER BY c.created_at, c.id;

-- name: GetExpenseComment :one
SELECT
    c.id,
    c.expense_id,
    c.body,
    c.created_at,
    c.deleted_at,
    u.id AS person_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id) AS person_has_identity,
    u.email AS person_email,
    u.name AS person_name,
    u.avatar_url AS person_avatar_url,
    u.default_currency AS person_default_currency,
    u.created_by_user_id AS person_created_by_user_id,
    u.created_at AS person_created_at,
    u.updated_at AS person_updated_at,
    u.deleted_at AS person_deleted_at
FROM expense_comments c
JOIN users u ON u.id = c.user_id
WHERE c.id = $1 AND c.expense_id = $2 AND c.deleted_at IS NULL;

-- name: DeleteExpenseComment :execrows
UPDATE expense_comments
SET deleted_at = $3
WHERE id = $1 AND expense_id = $2 AND deleted_at IS NULL;

-- name: ListExpenseGroupMemberIDs :many
SELECT user_id
FROM group_members
WHERE group_id = $1 AND removed_at IS NULL
ORDER BY user_id;

-- name: ListExpensePeopleByIDs :many
SELECT id, email, EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = users.id) AS has_identity, name, avatar_url, default_currency, created_by_user_id, created_at, updated_at, deleted_at
FROM users
WHERE id = ANY(sqlc.arg(user_ids)::uuid[])
ORDER BY id;

-- name: CreateExpenseFriendships :exec
INSERT INTO friendships (user_low_id, user_high_id)
SELECT LEAST(a, b), GREATEST(a, b)
FROM unnest(sqlc.arg(person_ids)::uuid[]) a
CROSS JOIN unnest(sqlc.arg(person_ids)::uuid[]) b
WHERE a < b
ON CONFLICT DO NOTHING;

-- name: CreateRecurringSchedule :one
INSERT INTO recurring_schedules (
    id,
    template_expense_id,
    frequency,
    next_date,
    created_by_user_id,
    created_at
) VALUES (
    $1,
    $2,
    $3,
    $4,
    $5,
    $6
)
RETURNING *;

-- name: GetActiveRecurringScheduleByTemplate :one
SELECT * FROM recurring_schedules
WHERE template_expense_id = $1 AND stopped_at IS NULL;

-- name: UpdateRecurringSchedule :one
-- The template's date and repeat drive the schedule, so both move together.
UPDATE recurring_schedules
SET frequency = $2,
    next_date = $3
WHERE id = $1 AND stopped_at IS NULL
RETURNING *;

-- name: LockRecurringSchedule :one
-- An edit holds the row the runner locks, so it reads the latest instance and
-- writes next_date only after any run in flight has committed.
SELECT * FROM recurring_schedules
WHERE id = $1 AND stopped_at IS NULL
FOR UPDATE;

-- name: LatestRecurringInstanceDateByTemplate :one
-- A rescheduled template must not replay a period that already has a copy, so
-- the latest copy date across all of the template's schedules is the bound
-- for the new next_date. Deleted copies still count: deleting one must not
-- bring it back.
SELECT expense_date
FROM expenses e
JOIN recurring_schedules rs ON rs.id = e.recurring_schedule_id
WHERE rs.template_expense_id = sqlc.arg(template_expense_id)
  AND e.id <> sqlc.arg(template_expense_id)
ORDER BY expense_date DESC
LIMIT 1;

-- name: StopRecurringSchedule :one
UPDATE recurring_schedules
SET stopped_at = $2
WHERE id = $1 AND stopped_at IS NULL
RETURNING *;

-- name: GetStoppedRecurringScheduleByTemplateAndStoppedAt :one
SELECT * FROM recurring_schedules
WHERE template_expense_id = $1 AND stopped_at = $2
ORDER BY created_at DESC, id DESC
LIMIT 1;

-- name: ReopenRecurringSchedule :one
UPDATE recurring_schedules
SET stopped_at = NULL,
    next_date = $2
WHERE id = $1 AND stopped_at IS NOT NULL
RETURNING *;

-- name: LockDueRecurringSchedule :one
-- Two API replicas cannot create the same due instance: the runner skips a row
-- another transaction already locked.
SELECT * FROM recurring_schedules
WHERE stopped_at IS NULL AND next_date <= $1
ORDER BY next_date, id
FOR UPDATE SKIP LOCKED
LIMIT 1;

-- name: AdvanceRecurringSchedule :exec
UPDATE recurring_schedules
SET next_date = $2
WHERE id = $1;

-- name: ListRecurringSchedulesForActor :many
SELECT rs.id, rs.template_expense_id, rs.frequency, rs.next_date,
       rs.created_by_user_id, rs.created_at, rs.stopped_at
FROM recurring_schedules rs
JOIN expenses e ON e.id = rs.template_expense_id
WHERE rs.stopped_at IS NULL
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
ORDER BY rs.next_date, rs.id;

-- name: GetRecurringScheduleForActor :one
SELECT rs.id, rs.template_expense_id, rs.frequency, rs.next_date,
       rs.created_by_user_id, rs.created_at, rs.stopped_at
FROM recurring_schedules rs
JOIN expenses e ON e.id = rs.template_expense_id
WHERE rs.id = sqlc.arg(id)
  AND rs.stopped_at IS NULL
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
  );

-- name: ListActivityFeed :many
-- The live subject join repeats the access rule of CanAccessExpense below; change both together.
SELECT
    a.id,
    a.actor_user_id,
    a.via_agent,
    a.kind,
    a.group_id,
    a.expense_id,
    a.payload,
    a.created_at,
    ar.read_at,
    actor.id AS actor_row_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = actor.id) AS actor_has_identity,
    actor.email AS actor_email,
    actor.name AS actor_name,
    actor.avatar_url AS actor_avatar_url,
    actor.default_currency AS actor_default_currency,
    actor.created_by_user_id AS actor_created_by_user_id,
    actor.created_at AS actor_created_at,
    actor.updated_at AS actor_updated_at,
    actor.deleted_at AS actor_deleted_at,
    subject.id AS subject_row_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = subject.id) AS subject_has_identity,
    subject.email AS subject_email,
    subject.name AS subject_name,
    subject.avatar_url AS subject_avatar_url,
    subject.default_currency AS subject_default_currency,
    subject.created_by_user_id AS subject_created_by_user_id,
    subject.created_at AS subject_created_at,
    subject.updated_at AS subject_updated_at,
    subject.deleted_at AS subject_deleted_at,
    COALESCE(g.name, '')::text AS group_name,
    CASE WHEN live_expense.id IS NOT NULL THEN COALESCE(paid.total_minor, 0) ELSE 0 END::bigint AS my_paid_minor,
    CASE WHEN live_expense.id IS NOT NULL THEN COALESCE(owed.total_minor, 0) ELSE 0 END::bigint AS my_owed_minor,
    COALESCE(live_expense.currency, '')::text AS subject_currency,
    COALESCE(live_expense.total_minor, 0)::bigint AS subject_total_minor,
    COALESCE(live_expense.kind, '')::text AS subject_kind
FROM activities a
JOIN activity_recipients ar ON ar.activity_id = a.id
    AND ar.user_id = sqlc.arg(user_id)::uuid
LEFT JOIN users actor ON actor.id = a.actor_user_id
LEFT JOIN users subject ON subject.id = CASE
    WHEN a.payload ? 'subject_person_id'
    THEN (a.payload ->> 'subject_person_id')::uuid
    ELSE NULL
END
LEFT JOIN groups g ON g.id = a.group_id
LEFT JOIN (
    SELECT expense_id, SUM(paid_minor) AS total_minor
    FROM expense_payers
    WHERE user_id = sqlc.arg(user_id)::uuid
    GROUP BY expense_id
) paid ON paid.expense_id = a.expense_id
LEFT JOIN expenses live_expense ON live_expense.id = a.expense_id
    AND live_expense.kind IN ('expense', 'payment')
    AND (
        (
            live_expense.group_id IS NOT NULL
            AND EXISTS (
                SELECT 1
                FROM group_members gm
                WHERE gm.group_id = live_expense.group_id
                  AND gm.user_id = sqlc.arg(user_id)::uuid
                  AND gm.removed_at IS NULL
            )
        )
        OR (
            live_expense.group_id IS NULL
            AND (
                EXISTS (
                    SELECT 1 FROM expense_payers p
                    WHERE p.expense_id = live_expense.id AND p.user_id = sqlc.arg(user_id)::uuid
                )
                OR EXISTS (
                    SELECT 1 FROM expense_shares s
                    WHERE s.expense_id = live_expense.id AND s.user_id = sqlc.arg(user_id)::uuid
                )
            )
        )
    )
LEFT JOIN (
    SELECT expense_id, SUM(owed_minor) AS total_minor
    FROM expense_shares
    WHERE user_id = sqlc.arg(user_id)::uuid
    GROUP BY expense_id
) owed ON owed.expense_id = a.expense_id
WHERE (
    sqlc.narg('group_id')::uuid IS NULL
    OR (
        a.group_id = sqlc.narg('group_id')::uuid
        AND EXISTS (
            SELECT 1
            FROM group_members gm
            WHERE gm.group_id = a.group_id
              AND gm.user_id = sqlc.arg(user_id)::uuid
              AND gm.removed_at IS NULL
        )
    )
)
  AND (
    NOT sqlc.arg('from_others')::boolean
    OR a.actor_user_id IS DISTINCT FROM sqlc.arg(user_id)::uuid
  )
  AND (
    a.kind <> 'comment_added'
    OR NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE b.blocker_id = sqlc.arg(user_id)::uuid AND b.blocked_id = a.actor_user_id
    )
  )
  AND (
    sqlc.narg('cursor_created_at')::timestamptz IS NULL
    OR (a.created_at, a.id) < (
        sqlc.narg('cursor_created_at')::timestamptz,
        sqlc.narg('cursor_id')::uuid
    )
)
ORDER BY a.created_at DESC, a.id DESC
LIMIT sqlc.arg(limit_count)::int;

-- name: ListExpenseHistory :many
SELECT
    a.id,
    a.actor_user_id,
    a.via_agent,
    a.kind,
    a.group_id,
    a.expense_id,
    a.payload,
    a.created_at,
    ar.read_at,
    actor.id AS actor_row_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = actor.id) AS actor_has_identity,
    actor.email AS actor_email,
    actor.name AS actor_name,
    actor.avatar_url AS actor_avatar_url,
    actor.default_currency AS actor_default_currency,
    actor.created_by_user_id AS actor_created_by_user_id,
    actor.created_at AS actor_created_at,
    actor.updated_at AS actor_updated_at,
    actor.deleted_at AS actor_deleted_at,
    subject.id AS subject_row_id,
    EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = subject.id) AS subject_has_identity,
    subject.email AS subject_email,
    subject.name AS subject_name,
    subject.avatar_url AS subject_avatar_url,
    subject.default_currency AS subject_default_currency,
    subject.created_by_user_id AS subject_created_by_user_id,
    subject.created_at AS subject_created_at,
    subject.updated_at AS subject_updated_at,
    subject.deleted_at AS subject_deleted_at,
    COALESCE(g.name, '')::text AS group_name,
    CASE WHEN live_expense.id IS NOT NULL THEN COALESCE(paid.total_minor, 0) ELSE 0 END::bigint AS my_paid_minor,
    CASE WHEN live_expense.id IS NOT NULL THEN COALESCE(owed.total_minor, 0) ELSE 0 END::bigint AS my_owed_minor,
    COALESCE(live_expense.currency, '')::text AS subject_currency,
    COALESCE(live_expense.total_minor, 0)::bigint AS subject_total_minor,
    COALESCE(live_expense.kind, '')::text AS subject_kind
FROM activities a
LEFT JOIN activity_recipients ar ON ar.activity_id = a.id
    AND ar.user_id = sqlc.arg(user_id)::uuid
LEFT JOIN users actor ON actor.id = a.actor_user_id
LEFT JOIN users subject ON subject.id = CASE
    WHEN a.payload ? 'subject_person_id'
    THEN (a.payload ->> 'subject_person_id')::uuid
    ELSE NULL
END
LEFT JOIN groups g ON g.id = a.group_id
LEFT JOIN (
    SELECT expense_id, SUM(paid_minor) AS total_minor
    FROM expense_payers
    WHERE user_id = sqlc.arg(user_id)::uuid
    GROUP BY expense_id
) paid ON paid.expense_id = a.expense_id
LEFT JOIN expenses live_expense ON live_expense.id = a.expense_id AND live_expense.kind IN ('expense', 'payment')
LEFT JOIN (
    SELECT expense_id, SUM(owed_minor) AS total_minor
    FROM expense_shares
    WHERE user_id = sqlc.arg(user_id)::uuid
    GROUP BY expense_id
) owed ON owed.expense_id = a.expense_id
WHERE a.expense_id = sqlc.arg(expense_id)::uuid
  AND (
    a.kind <> 'comment_added'
    OR NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE b.blocker_id = sqlc.arg(user_id)::uuid AND b.blocked_id = a.actor_user_id
    )
  )
ORDER BY a.created_at DESC, a.id DESC;

-- name: CanAccessExpense :one
SELECT EXISTS (
    SELECT 1
    FROM expenses e
    WHERE e.id = sqlc.arg(expense_id)::uuid
      AND (
        (
            e.group_id IS NOT NULL
            AND EXISTS (
                SELECT 1
                FROM group_members gm
                WHERE gm.group_id = e.group_id
                  AND gm.user_id = sqlc.arg(user_id)::uuid
                  AND gm.removed_at IS NULL
            )
        )
        OR (
            e.group_id IS NULL
            AND (
                EXISTS (
                    SELECT 1 FROM expense_payers p
                    WHERE p.expense_id = e.id AND p.user_id = sqlc.arg(user_id)::uuid
                )
                OR EXISTS (
                    SELECT 1 FROM expense_shares s
                    WHERE s.expense_id = e.id AND s.user_id = sqlc.arg(user_id)::uuid
                )
            )
        )
      )
);

-- name: CountUnreadActivities :one
SELECT count(*)
FROM activity_recipients ar
JOIN activities a ON a.id = ar.activity_id
WHERE ar.user_id = sqlc.arg(user_id)::uuid
  AND ar.read_at IS NULL
  AND (
    a.kind <> 'comment_added'
    OR NOT EXISTS (
        SELECT 1 FROM blocks b
        WHERE b.blocker_id = ar.user_id AND b.blocked_id = a.actor_user_id
    )
  );

-- name: MarkActivityRead :exec
UPDATE activity_recipients
SET read_at = sqlc.arg(read_at)
WHERE user_id = sqlc.arg(user_id)::uuid
  AND read_at IS NULL
  AND activity_id = sqlc.arg(activity_id)::uuid;

-- name: MarkAllActivitiesRead :exec
UPDATE activity_recipients
SET read_at = sqlc.arg(read_at)
WHERE user_id = sqlc.arg(user_id)::uuid AND read_at IS NULL;

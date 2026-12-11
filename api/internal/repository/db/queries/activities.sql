-- name: CreateActivity :one
INSERT INTO activities (
    id,
    actor_user_id,
    via_agent,
    kind,
    group_id,
    expense_id,
    payload,
    created_at
) VALUES (
    $1,
    $2,
    $3,
    $4,
    $5,
    $6,
    $7,
    $8
)
RETURNING id, actor_user_id, via_agent, kind, group_id, expense_id, payload, created_at;

-- name: AddActivityRecipient :exec
-- read_at is NULL for unread recipients; the actor is inserted with read_at set
-- so their own action does not count towards their notification badge.
INSERT INTO activity_recipients (
    activity_id,
    user_id,
    read_at,
    push_state
) VALUES (
    $1,
    $2,
    $3,
    $4
);

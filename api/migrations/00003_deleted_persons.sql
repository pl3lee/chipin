-- +goose Up
-- A deleted person keeps their row so shared records (expenses, payments,
-- comments, conversions and activity) still add up for everyone else. The row
-- loses every identity (email, google_subject, avatar) and is read as a
-- placeholder-that-cannot-be-claimed through deleted_at.
ALTER TABLE users ADD COLUMN deleted_at TIMESTAMPTZ;
CREATE INDEX users_deleted_at_idx ON users (deleted_at) WHERE deleted_at IS NOT NULL;

-- A claim used to record the claimed placeholder as the subject of its
-- activities, then delete the placeholder row. Point those rows at the person
-- who claimed it, when the activity still knows who that was.
UPDATE activities
SET payload = jsonb_set(payload, '{subject_person_id}', to_jsonb(actor_user_id::text))
WHERE kind = 'placeholder_claimed'
  AND actor_user_id IS NOT NULL
  AND payload ->> 'subject_person_id' IS NOT NULL
  AND NOT EXISTS (
      SELECT 1
      FROM users u
      WHERE u.id::text = activities.payload ->> 'subject_person_id'
  );

-- Activities used to carry a copy of the subject's name. The name has to come
-- from users, which keeps a deleted person's name out of the payloads.
UPDATE activities
SET payload = payload - 'subject_person_name'
WHERE payload ? 'subject_person_name';

-- +goose Down
DROP INDEX users_deleted_at_idx;
ALTER TABLE users DROP COLUMN deleted_at;

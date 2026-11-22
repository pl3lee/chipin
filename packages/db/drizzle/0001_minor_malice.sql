ALTER TABLE "users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_key" ON "users" USING btree (lower("username"));
--> statement-breakpoint
/* Backfill: derive a unique, url-safe username from the email local part for every existing
   account. Sanitised to [a-z0-9_-], prefixed when it does not start with a letter or digit,
   capped so an "-N" suffix still fits inside 30 characters, and de-duplicated with -2, -3, …
   The unique index above is created first, so a bug here fails the migration instead of
   leaving duplicate handles behind. */
DO $$
DECLARE
  account RECORD;
  base TEXT;
  candidate TEXT;
  attempt INT;
BEGIN
  FOR account IN
    SELECT "id", "email" FROM "users" WHERE "username" IS NULL ORDER BY "created_at", "id"
  LOOP
    base := lower(split_part(coalesce(account."email", ''), '@', 1));
    base := regexp_replace(base, '[^a-z0-9_-]', '', 'g');
    base := left(base, 26);
    IF length(base) < 3 THEN
      base := 'user';
    END IF;
    IF base !~ '^[a-z0-9]' THEN
      base := left('u' || base, 27);
    END IF;
    candidate := base;
    attempt := 2;
    WHILE EXISTS (SELECT 1 FROM "users" WHERE lower("username") = candidate) LOOP
      candidate := base || '-' || attempt;
      attempt := attempt + 1;
    END LOOP;
    UPDATE "users" SET "username" = candidate WHERE "id" = account."id";
  END LOOP;
END $$;

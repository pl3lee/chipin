import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inArray, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { groups, users } from "@chipin/db";
import type { User } from "@chipin/db";
import { getDb } from "../src/db";
import { isAppError } from "../src/errors";
import { login, register, simpleLogin } from "../src/identity/index";
import {
  GOOGLE_ONLY_MESSAGE,
  SIMPLE_MODE_MESSAGE,
  assertPasswordAuthEnabled,
  assertSimpleAuthEnabled,
  authMode,
} from "../src/identity/auth-mode";
import { hashPassword } from "../src/identity/password";
import { createUser, findUserByUsername } from "../src/identity/repo";
import { USERNAME_MAX_LENGTH, normalizeUsername, validateUsername } from "../src/identity/username";
import { createGroup, createInviteLink, getGroup } from "../src/groups/index";

const meta = { ip: "127.0.0.1", userAgent: "vitest" };

/* ------------------------------------------------------------- unit: switch */

describe("AUTH_MODE switch", () => {
  const original = process.env.AUTH_MODE;
  afterEach(() => {
    if (original === undefined) delete process.env.AUTH_MODE;
    else process.env.AUTH_MODE = original;
  });

  it("defaults to simple when unset", () => {
    delete process.env.AUTH_MODE;
    expect(authMode()).toBe("simple");
  });

  it("treats an empty or unknown value as simple", () => {
    process.env.AUTH_MODE = "";
    expect(authMode()).toBe("simple");
    process.env.AUTH_MODE = "saml";
    expect(authMode()).toBe("simple");
  });

  it("recognises google-only mode", () => {
    process.env.AUTH_MODE = "google";
    expect(authMode()).toBe("google");
    process.env.AUTH_MODE = " GOOGLE ";
    expect(authMode()).toBe("google");
  });

  it("closes password and username sign-in in google mode", () => {
    process.env.AUTH_MODE = "google";
    expect(() => assertPasswordAuthEnabled()).toThrow(GOOGLE_ONLY_MESSAGE);
    expect(() => assertSimpleAuthEnabled()).toThrow(/Google sign-in/);
  });

  it("recognises password case-insensitively", () => {
    process.env.AUTH_MODE = "password";
    expect(authMode()).toBe("password");
    process.env.AUTH_MODE = " PASSWORD ";
    expect(authMode()).toBe("password");
  });

  it("refuses password flows in simple mode with the documented error", () => {
    process.env.AUTH_MODE = "simple";
    let caught: unknown;
    try {
      assertPasswordAuthEnabled();
    } catch (error) {
      caught = error;
    }
    expect(isAppError(caught)).toBe(true);
    if (isAppError(caught)) {
      expect(caught.code).toBe("bad_request");
      expect(caught.status).toBe(400);
      expect(caught.message).toBe("Password auth is disabled in simple mode. Use POST /api/auth/simple.");
      expect(caught.message).toBe(SIMPLE_MODE_MESSAGE);
    }
  });

  it("lets password flows through in password mode", () => {
    process.env.AUTH_MODE = "password";
    expect(() => assertPasswordAuthEnabled()).not.toThrow();
  });

  it("hides the simple endpoint in password mode", () => {
    process.env.AUTH_MODE = "password";
    let caught: unknown;
    try {
      assertSimpleAuthEnabled();
    } catch (error) {
      caught = error;
    }
    expect(isAppError(caught)).toBe(true);
    if (isAppError(caught)) {
      expect(caught.code).toBe("not_found");
      expect(caught.status).toBe(404);
    }
  });

  it("keeps the simple endpoint available in simple mode", () => {
    process.env.AUTH_MODE = "simple";
    expect(() => assertSimpleAuthEnabled()).not.toThrow();
  });
});

/* ----------------------------------------------------- unit: username rules */

describe("username validation", () => {
  it("normalises case and surrounding whitespace", () => {
    expect(normalizeUsername("  Maya_92 ")).toBe("maya_92");
    expect(validateUsername("  Maya_92 ")).toBe("maya_92");
  });

  it.each(["maya", "a_b-c9", "abc", "9lives", "a".repeat(USERNAME_MAX_LENGTH)])("accepts %s", (username) => {
    expect(validateUsername(username)).toBe(username.toLowerCase());
  });

  it.each([
    "",
    "ab",
    "a".repeat(USERNAME_MAX_LENGTH + 1),
    "-maya",
    "_maya",
    "maya chen",
    "maya@example.com",
    "mäya",
    "maya!",
    "maya.chen",
  ])("rejects %j", (username) => {
    let caught: unknown;
    try {
      validateUsername(username);
    } catch (error) {
      caught = error;
    }
    expect(isAppError(caught)).toBe(true);
    if (isAppError(caught)) {
      expect(caught.code).toBe("validation_error");
      expect(caught.status).toBe(422);
      expect(caught.extra.fields).toHaveProperty("username");
    }
  });
});

/* --------------------------------------------- postgres-backed integration */

const enabled = Boolean(process.env.DATABASE_URL);

describe.skipIf(!enabled)("simple auth against postgres", () => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const createdUserIds: string[] = [];
  const createdGroupIds: string[] = [];
  const originalMode = process.env.AUTH_MODE;
  let owner: User;

  beforeAll(async () => {
    process.env.AUTH_MODE = "simple";
    owner = await createUser({ name: "Simple Owner", username: `owner-${suffix}`, email: null });
    createdUserIds.push(owner.id);
  });

  afterAll(async () => {
    const db = getDb();
    if (createdGroupIds.length > 0) await db.delete(groups).where(inArray(groups.id, createdGroupIds));
    if (createdUserIds.length > 0) await db.delete(users).where(inArray(users.id, createdUserIds));
    if (originalMode === undefined) delete process.env.AUTH_MODE;
    else process.env.AUTH_MODE = originalMode;
  });

  it("creates the account on first use and reuses the same row afterwards", async () => {
    const username = `demo-${suffix}`;
    const first = await simpleLogin({ username }, meta);
    createdUserIds.push(first.session.user.id);

    expect(first.created).toBe(true);
    expect(first.session.user.username).toBe(username);
    expect(first.session.user.email).toBeNull();
    expect(first.session.user.emailVerified).toBe(false);
    expect(first.session.user.plan).toBe("free");
    expect(first.session.entitlements.plan).toBe("free");
    expect(first.token).toHaveLength(43);

    // Case-insensitive reuse, no duplicate row.
    const second = await simpleLogin({ username: `  ${username.toUpperCase()}  ` }, meta);
    expect(second.created).toBe(false);
    expect(second.session.user.id).toBe(first.session.user.id);
    expect(second.token).not.toBe(first.token);

    const rows = await getDb()
      .select()
      .from(users)
      .where(sql`lower(${users.username}) = ${username}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.email).toBeNull();
    expect(rows[0]?.passwordHash).toBeNull();
  });

  it("reuses a password account that already owns the handle", async () => {
    const username = `shared-${suffix}`;
    const existing = await createUser({
      name: "Shared Handle",
      username,
      email: `shared-${suffix}@chipin.test`,
      passwordHash: await hashPassword("password123"),
    });
    createdUserIds.push(existing.id);

    const result = await simpleLogin({ username }, meta);
    expect(result.created).toBe(false);
    expect(result.session.user.id).toBe(existing.id);
    expect(result.session.user.email).toBe(`shared-${suffix}@chipin.test`);
    expect(await findUserByUsername(username)).toMatchObject({ id: existing.id });
  });

  it("rejects bad usernames without creating anything", async () => {
    const before = (await getDb().select({ id: users.id }).from(users)).length;
    await expect(simpleLogin({ username: "no" }, meta)).rejects.toMatchObject({
      code: "validation_error",
      status: 422,
    });
    await expect(simpleLogin({ username: "not a username" }, meta)).rejects.toMatchObject({
      code: "validation_error",
    });
    const after = (await getDb().select({ id: users.id }).from(users)).length;
    expect(after).toBe(before);
  });

  it("joins a group when the sign-in carries an invite token", async () => {
    const group = await createGroup(owner, { name: "Simple invite", type: "other", currency: "USD" });
    createdGroupIds.push(group.id);
    const link = await createInviteLink(owner, group.id);
    const token = decodeURIComponent(link.url.split("invite=")[1] ?? "");
    expect(token.length).toBeGreaterThan(10);

    const joiner = await simpleLogin({ username: `join-${suffix}`, inviteToken: token }, meta);
    createdUserIds.push(joiner.session.user.id);
    expect(joiner.created).toBe(true);
    expect(joiner.joinedGroupId).toBe(group.id);

    const detail = await getGroup(joiner.session.user.id, group.id);
    expect(detail.memberCount).toBe(2);
    expect(detail.members.some((member) => member.userId === joiner.session.user.id)).toBe(true);
  });

  it("keeps password auth working when AUTH_MODE=password", async () => {
    process.env.AUTH_MODE = "password";
    const email = `pw-${suffix}@chipin.test`;
    const username = `pw-${suffix}`;
    const pwUser = await createUser({
      name: "Password User",
      username,
      email,
      passwordHash: await hashPassword("password123"),
    });
    createdUserIds.push(pwUser.id);

    const result = await login({ email, password: "password123" }, { ip: `198.51.100.${Math.floor(Math.random() * 200)}`, userAgent: "vitest" });
    expect(result.session.user.id).toBe(pwUser.id);
    expect(result.session.user.email).toBe(email);
    expect(result.session.user.username).toBe(username);

    await expect(
      login({ email, password: "wrong-password" }, { ip: "198.51.100.250", userAgent: null }),
    ).rejects.toMatchObject({ code: "unauthorized" });

    // Email registration still works in password mode.
    const registered = await register(
      { name: "Registered User", email: `reg-${suffix}@chipin.test`, password: "password123" },
      { ip: "198.51.100.251", userAgent: null },
    );
    createdUserIds.push(registered.session.user.id);
    expect(registered.session.user.email).toBe(`reg-${suffix}@chipin.test`);

    // And the simple endpoint is gone.
    await expect(simpleLogin({ username: `fresh-${suffix}` }, meta)).rejects.toMatchObject({
      code: "not_found",
      status: 404,
    });
  });
});

/* --------------------------------------------------- migration backfill SQL */

describe.skipIf(!enabled)("username backfill migration", () => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const createdUserIds: string[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await getDb().delete(users).where(inArray(users.id, createdUserIds));
    }
  });

  /** The DO block is the last statement of the 0001 migration; run it exactly as shipped. */
  function backfillSql(): string {
    const migrationsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../db/drizzle");
    const file = readdirSync(migrationsDir)
      .filter((name) => /^0001_.*\.sql$/.test(name))
      .sort()[0];
    expect(file).toBeTruthy();
    const contents = readFileSync(path.join(migrationsDir, file!), "utf8");
    const statement = contents
      .split("--> statement-breakpoint")
      .map((part) => part.trim())
      .find((part) => part.includes("DO $$"));
    expect(statement).toBeTruthy();
    return statement!;
  }

  it("derives sanitised, de-duplicated usernames from the email local part", async () => {
    const base = `mayabf${suffix}`;
    const inserted = await getDb()
      .insert(users)
      .values([
        { name: "Backfill one", email: `maya.bf.${suffix}@one.test` },
        { name: "Backfill two", email: `maya.bf.${suffix}@two.test` },
        { name: "Backfill odd", email: `-odd.${suffix}@three.test` },
        { name: "Backfill short", email: "a@four.test" },
        { name: "Backfill no email", email: null },
      ])
      .returning({ id: users.id });
    createdUserIds.push(...inserted.map((row) => row.id));

    await getDb().$client.unsafe(backfillSql());

    const rows = await getDb()
      .select({ username: users.username, email: users.email })
      .from(users)
      .where(inArray(users.id, inserted.map((row) => row.id)));

    const byEmail = new Map(rows.map((row) => [row.email, row.username]));
    const usernames = rows.map((row) => row.username);
    expect(usernames.every((name) => typeof name === "string")).toBe(true);
    expect(new Set(usernames.map((name) => name!.toLowerCase())).size).toBe(rows.length);
    for (const name of usernames) {
      expect(name).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
      expect(name!.length).toBeLessThanOrEqual(USERNAME_MAX_LENGTH);
    }

    // Same local part twice → -2 suffix, in created_at/id order.
    expect(byEmail.get(`maya.bf.${suffix}@one.test`)).toBe(base);
    expect(byEmail.get(`maya.bf.${suffix}@two.test`)).toBe(`${base}-2`);
    // Sanitised leading "-" gets the "u" prefix so it starts with a letter.
    expect(byEmail.get(`-odd.${suffix}@three.test`)).toMatch(/^u-?odd/);
    // Too-short and email-less rows fall back to the "user" stem.
    expect(byEmail.get("a@four.test")).toMatch(/^user/);
    expect(byEmail.get(null)).toMatch(/^user/);
  });
});

// One pool per test file: close it after every suite above has finished with it.
afterAll(async () => {
  if (enabled) await getDb().$client.end({ timeout: 5 });
});

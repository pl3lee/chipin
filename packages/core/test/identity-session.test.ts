import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import {
  SESSION_TTL_MS,
  isSessionExpired,
  newSessionToken,
  sessionCookieOptions,
  sessionExpiresAt,
} from "../src/identity/session";
import {
  LOGIN_LIMIT,
  REGISTER_LIMIT,
  assertLoginAllowed,
  assertRegisterAllowed,
  hit,
  loginKey,
  resetRateLimits,
} from "../src/identity/rate-limit";
import { startOfDayInZone } from "../src/identity/time";
import { isAppError } from "../src/errors";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

describe("session tokens", () => {
  it("stores only a sha-256 hash of the token", () => {
    const session = newSessionToken();
    expect(session.token).toHaveLength(43); // 32 random bytes, base64url
    expect(session.tokenHash).toBe(sha256(session.token));
    expect(session.tokenHash).not.toContain(session.token);
    expect(session.tokenHash).toHaveLength(64);
  });

  it("never repeats a token", () => {
    const tokens = new Set(Array.from({ length: 200 }, () => newSessionToken().token));
    expect(tokens.size).toBe(200);
  });

  it("expires 30 days after issue", () => {
    const now = new Date("2026-03-01T12:00:00.000Z");
    const expiresAt = sessionExpiresAt(now);
    expect(expiresAt.getTime() - now.getTime()).toBe(SESSION_TTL_MS);
    expect(isSessionExpired(expiresAt, new Date(now.getTime() + SESSION_TTL_MS - 1))).toBe(false);
    expect(isSessionExpired(expiresAt, new Date(now.getTime() + SESSION_TTL_MS))).toBe(true);
    expect(isSessionExpired(expiresAt, new Date(now.getTime() + SESSION_TTL_MS + 60_000))).toBe(true);
  });

  it("sets a lax, httpOnly, 30-day cookie and only marks it secure over https", () => {
    const http = sessionCookieOptions("http://localhost:3000");
    expect(http).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", secure: false });
    expect(http.maxAge).toBe(30 * 24 * 60 * 60);
    expect(sessionCookieOptions("https://chipin.example.com").secure).toBe(true);
  });
});

describe("login rate limit", () => {
  beforeEach(() => resetRateLimits());

  it("allows 10 attempts per ip+email then refuses with a retry hint", () => {
    const now = Date.UTC(2026, 4, 1, 9, 0, 0);
    for (let attempt = 1; attempt <= LOGIN_LIMIT; attempt += 1) {
      expect(() => assertLoginAllowed("203.0.113.9", "maya@example.com", now)).not.toThrow();
    }
    let caught: unknown;
    try {
      assertLoginAllowed("203.0.113.9", "maya@example.com", now);
    } catch (error) {
      caught = error;
    }
    expect(isAppError(caught)).toBe(true);
    if (isAppError(caught)) {
      expect(caught.code).toBe("rate_limited");
      expect(caught.status).toBe(429);
      expect(Number(caught.extra.retryAfter)).toBeGreaterThan(0);
    }
    // A different email or a different IP is a separate bucket.
    expect(() => assertLoginAllowed("203.0.113.9", "sam@example.com", now)).not.toThrow();
    expect(() => assertLoginAllowed("198.51.100.7", "maya@example.com", now)).not.toThrow();
  });

  it("forgets attempts once the ten-minute window passes", () => {
    const start = Date.UTC(2026, 4, 1, 9, 0, 0);
    for (let attempt = 0; attempt < LOGIN_LIMIT; attempt += 1) assertLoginAllowed("ip", "a@b.co", start);
    expect(() => assertLoginAllowed("ip", "a@b.co", start + 10 * 60 * 1000)).not.toThrow();
  });

  it("counts registrations per ip, five per hour", () => {
    const now = Date.UTC(2026, 4, 1, 9, 0, 0);
    for (let attempt = 0; attempt < REGISTER_LIMIT; attempt += 1) {
      expect(() => assertRegisterAllowed("203.0.113.9", now)).not.toThrow();
    }
    expect(() => assertRegisterAllowed("203.0.113.9", now)).toThrowError(/Too many accounts/);
    expect(() => assertRegisterAllowed("198.51.100.7", now)).not.toThrow();
  });

  it("reports remaining attempts and a retry window", () => {
    const now = Date.UTC(2026, 4, 1, 9, 0, 0);
    const first = hit(loginKey("ip", "a@b.co"), 2, 1000, now);
    expect(first).toMatchObject({ allowed: true, remaining: 1, retryAfter: 0 });
    hit(loginKey("ip", "a@b.co"), 2, 1000, now + 10);
    const third = hit(loginKey("ip", "a@b.co"), 2, 1000, now + 20);
    expect(third.allowed).toBe(false);
    expect(third.retryAfter).toBeGreaterThan(0);
  });
});

describe("startOfDayInZone", () => {
  it("uses the user's calendar day, not UTC", () => {
    // 2026-05-01T03:30Z is still 2026-04-30 in Los Angeles.
    const start = startOfDayInZone(new Date("2026-05-01T03:30:00.000Z"), "America/Los_Angeles");
    expect(start.toISOString()).toBe("2026-04-30T07:00:00.000Z");
  });

  it("handles UTC and unknown zones", () => {
    expect(startOfDayInZone(new Date("2026-05-01T03:30:00.000Z"), "UTC").toISOString()).toBe(
      "2026-05-01T00:00:00.000Z",
    );
    expect(startOfDayInZone(new Date("2026-05-01T03:30:00.000Z"), "Not/AZone").toISOString()).toBe(
      "2026-05-01T00:00:00.000Z",
    );
  });
});

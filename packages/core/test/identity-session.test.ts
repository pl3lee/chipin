import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  SESSION_TTL_MS,
  isSessionExpired,
  newSessionToken,
  sessionCookieOptions,
  sessionExpiresAt,
} from "../src/identity/session";
import { startOfDayInZone } from "../src/identity/time";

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

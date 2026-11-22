import { AppError } from "../errors";
import { randomToken, sha256 } from "../crypto";
import * as repo from "./repo";

export const VERIFY_TOKEN_TTL_MS = 48 * 60 * 60 * 1000;
export const RESET_TOKEN_TTL_MS = 60 * 60 * 1000;

export type EmailTokenPurpose = "verify_email" | "reset_password";

function invalidToken(): AppError {
  return new AppError("invalid_token", "This link is invalid or has expired.", 400);
}

/** Issues a fresh single-use token and returns the raw value for the email link. */
export async function issueEmailToken(input: {
  userId: string;
  purpose: EmailTokenPurpose;
  ttlMs: number;
  now?: Date;
}): Promise<{ token: string; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const token = randomToken(32);
  const expiresAt = new Date(now.getTime() + input.ttlMs);
  await repo.invalidateEmailTokens(input.userId, input.purpose);
  await repo.insertEmailTokenRow({ userId: input.userId, purpose: input.purpose, tokenHash: sha256(token), expiresAt });
  return { token, expiresAt };
}

/** Consumes the token exactly once and returns the owning user id. */
export async function consumeEmailToken(input: {
  token: string;
  purpose: EmailTokenPurpose;
  now?: Date;
}): Promise<{ userId: string }> {
  const now = input.now ?? new Date();
  if (!input.token || input.token.length < 10) throw invalidToken();
  const row = await repo.consumeEmailTokenRow(sha256(input.token), input.purpose, now);
  if (!row) throw invalidToken();
  return row;
}

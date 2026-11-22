import { validationError } from "../errors";

/**
 * Username rules, shared by the API schema, the simple-auth use-case and the seeder.
 * Lowercase, 3-30 characters, starts with a letter or digit, then [a-z0-9_-].
 */

export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 30;
export const USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

export function normalizeUsername(value: string): string {
  return value.trim().toLowerCase();
}

/** Returns a human problem description, or null when the username is fine. */
export function usernameProblem(value: string): string | null {
  const username = normalizeUsername(value);
  if (username.length < USERNAME_MIN_LENGTH) return "Usernames need at least 3 characters.";
  if (username.length > USERNAME_MAX_LENGTH) return "Usernames can be at most 30 characters.";
  if (!USERNAME_PATTERN.test(username)) {
    return "Usernames start with a letter or number and use only a-z, 0-9, - or _.";
  }
  return null;
}

/** Normalises and validates; throws a validation_error (422) with a field message. */
export function validateUsername(value: string): string {
  const problem = usernameProblem(value);
  if (problem) throw validationError(problem, { username: problem });
  return normalizeUsername(value);
}

/** Display name for a brand-new username-only account: the handle as typed. */
export function displayNameForUsername(value: string): string {
  const trimmed = value.trim();
  return (trimmed || normalizeUsername(value)).slice(0, 80);
}

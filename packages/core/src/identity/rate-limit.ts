import { rateLimited } from "../errors";

/**
 * Process-local fixed-window rate limiter. Enough to blunt brute force in this deployment:
 * a single web process owns the login endpoint, and the window resets on restart.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

export const LOGIN_LIMIT = 10;
export const LOGIN_WINDOW_MS = 10 * 60 * 1000;
export const REGISTER_LIMIT = 5;
export const REGISTER_WINDOW_MS = 60 * 60 * 1000;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  /** Whole seconds until the window resets; 0 when allowed. */
  retryAfter: number;
}

export function hit(key: string, limit: number, windowMs: number, now: number = Date.now()): RateLimitResult {
  const existing = buckets.get(key);
  const bucket = existing && existing.resetAt > now ? existing : { count: 0, resetAt: now + windowMs };
  bucket.count += 1;
  buckets.set(key, bucket);
  const allowed = bucket.count <= limit;
  return {
    allowed,
    remaining: Math.max(0, limit - bucket.count),
    retryAfter: allowed ? 0 : Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

export function resetRateLimits(): void {
  buckets.clear();
}

/** Opportunistic cleanup so a long-lived process does not accumulate keys. */
export function pruneRateLimits(now: number = Date.now()): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function loginKey(ip: string, email: string): string {
  return `login:${ip}:${email.trim().toLowerCase()}`;
}

export function registerKey(ip: string): string {
  return `register:${ip}`;
}

function retryMessage(retryAfter: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  return `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export function assertLoginAllowed(ip: string, email: string, now: number = Date.now()): void {
  pruneRateLimits(now);
  const result = hit(loginKey(ip, email), LOGIN_LIMIT, LOGIN_WINDOW_MS, now);
  if (!result.allowed) throw rateLimited(retryMessage(result.retryAfter), result.retryAfter);
}

export function assertRegisterAllowed(ip: string, now: number = Date.now()): void {
  pruneRateLimits(now);
  const result = hit(registerKey(ip), REGISTER_LIMIT, REGISTER_WINDOW_MS, now);
  if (!result.allowed) {
    const minutes = Math.max(1, Math.ceil(result.retryAfter / 60));
    throw rateLimited(`Too many accounts created from this network. Try again in ${minutes} minutes.`, result.retryAfter);
  }
}

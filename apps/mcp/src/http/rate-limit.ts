import type { Request, RequestHandler, Response } from "express";

interface Bucket {
  count: number;
  resetAt: number;
}

export interface RateLimitOptions {
  windowMs?: number;
  max?: number;
  /** Extra key material, e.g. the grant type, so polling and assertion exchange get own budgets. */
  key?: (req: Request) => string;
  message?: string;
}

/**
 * Fixed-window, in-memory limiter for the unauthenticated auth endpoints. Single-instance only;
 * the deployment runs one MCP container, so an in-process map is enough.
 */
export function rateLimit(options: RateLimitOptions = {}): RequestHandler {
  const windowMs = options.windowMs ?? 60_000;
  const max = options.max ?? 10;
  const buckets = new Map<string, Bucket>();
  let lastSweep = Date.now();

  function sweep(now: number) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return (req: Request, res: Response, next) => {
    const now = Date.now();
    sweep(now);
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const key = `${ip}:${options.key?.(req) ?? "default"}`;
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfter));
      res.status(429).json({
        error: {
          code: "rate_limited",
          message: options.message ?? "Too many requests. Try again shortly.",
          retryAfter,
        },
      });
      return;
    }
    next();
  };
}

/** The claim grant needs a bigger budget than assertion exchange: polling every 5s is 12/min. */
export function tokenGrantKey(req: Request): string {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const grantType = typeof body.grant_type === "string" ? body.grant_type : "";
  return grantType === "urn:workos:agent-auth:grant-type:claim" ? "token:claim" : "token:other";
}

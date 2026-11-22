import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError, toAppError } from "@chipin/core";

export type JsonObject = Record<string, unknown>;

/** Consistent error body: `{ error: { code, message, ...extra } }`. */
export function sendError(res: Response, error: unknown, headers: Record<string, string> = {}): void {
  const appError = toAppError(error);
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...appError.extra,
    },
  });
}

/**
 * OAuth-shaped error body for /oauth2/token, /oauth2/revoke and the identity_assertion 401s:
 * RFC 6749 / RFC 8628 use flat `{ error, error_description }` fields.
 */
export function sendOAuthError(res: Response, error: unknown, headers: Record<string, string> = {}): void {
  const appError = toAppError(error);
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.status(appError.status).json({
    error: appError.code,
    error_description: appError.message,
    ...appError.extra,
  });
}

export function noStore(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
}

/** Wrap an async handler so rejected promises reach Express' error handler. */
export function route(handler: (req: Request, res: Response) => Promise<void> | void): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

export function clientName(req: Request): string | null {
  const header = req.header("x-agent-client-name")?.trim();
  return header ? header.slice(0, 120) : null;
}

export function userAgent(req: Request): string | null {
  const value = req.header("user-agent")?.trim();
  return value ? value.slice(0, 300) : null;
}

export function clientIp(req: Request): string {
  return req.ip ?? req.socket.remoteAddress ?? "unknown";
}

export function oauthHeaders(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

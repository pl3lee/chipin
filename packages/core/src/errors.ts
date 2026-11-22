import type { ErrorCode } from "@chipin/contracts";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status = 400,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "AppError";
  }

  toJSON() {
    return { error: { code: this.code, message: this.message, ...this.extra } };
  }
}

export const badRequest = (message: string, extra?: Record<string, unknown>) =>
  new AppError("bad_request", message, 400, extra);
export const validationError = (message: string, fields?: Record<string, string>) =>
  new AppError("validation_error", message, 422, fields ? { fields } : {});
export const unauthorized = (message = "Sign in to continue") => new AppError("unauthorized", message, 401);
export const forbidden = (message = "You do not have access to this") => new AppError("forbidden", message, 403);
export const notFound = (what = "Resource") => new AppError("not_found", `${what} not found`, 404);
export const conflict = (message: string) => new AppError("conflict", message, 409);
export const proRequired = (feature: string) =>
  new AppError("pro_required", `${feature} is a Pro feature`, 402, { feature });
export const rateLimited = (message: string, retryAfter?: number) =>
  new AppError("rate_limited", message, 429, retryAfter ? { retryAfter } : {});

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

export function toAppError(error: unknown): AppError {
  if (isAppError(error)) return error;
  const message = error instanceof Error ? error.message : "Something went wrong";
  return new AppError("server_error", message, 500);
}

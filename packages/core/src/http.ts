import type { ErrorCode } from "@chipin/contracts";
import { AppError, toAppError } from "./errors";

export interface JsonResponse {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export function json(status: number, body: unknown, headers?: Record<string, string>): JsonResponse {
  return { status, body, headers };
}

export function errorResponse(error: unknown): JsonResponse {
  const appError = toAppError(error);
  return { status: appError.status, body: appError.toJSON() };
}

/** Parse and validate a query string into a plain object (repeated keys become arrays). */
export function searchParamsToObject(params: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    out[key] = values.length > 1 ? values : (values[0] ?? "");
  }
  return out;
}

export class HttpError extends AppError {
  constructor(status: number, code: ErrorCode, message: string) {
    super(code, message, status);
  }
}

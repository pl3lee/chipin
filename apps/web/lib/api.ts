import "server-only";
import type { ApiError, ErrorCode } from "@chipin/contracts";
import { cookies, headers } from "next/headers";

function baseUrl(): string {
  if (process.env.WEB_BASE_URL) return process.env.WEB_BASE_URL.replace(/\/$/, "");
  const h = process.env.PORT ? `localhost:${process.env.PORT}` : "localhost:3000";
  return `http://${h}`;
}

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly payload?: ApiError,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "DELETE" | "PUT";
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  bearer?: string;
  cookie?: string;
  signal?: AbortSignal;
}

/** Server-side fetch against our own API, forwarding the caller's session cookie. */
export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = new URL(`/api${path.startsWith("/") ? path : `/${path}`}`, baseUrl());
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const cookie = options.cookie ?? (await cookies()).toString();
  const result = await fetch(url, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(options.bearer ? { authorization: `Bearer ${options.bearer}` } : {}),
      ...(await forwardedHost()),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    cache: "no-store",
    signal: options.signal,
  });
  const text = await result.text();
  const payload = text ? safeJson(text) : null;
  if (!result.ok) {
    const error = payload as ApiError | null;
    throw new ApiRequestError(
      result.status,
      error?.error?.code ?? "server_error",
      error?.error?.message ?? `Request failed (${result.status})`,
      error ?? undefined,
    );
  }
  return payload as T;
}

async function forwardedHost(): Promise<Record<string, string>> {
  try {
    const h = await headers();
    const host = h.get("host");
    return host ? { "x-forwarded-host": host } : {};
  } catch {
    return {};
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { error: { code: "server_error", message: text.slice(0, 200) } };
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return "Something went wrong";
}

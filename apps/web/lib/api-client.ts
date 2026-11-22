import type { ApiError, ErrorCode } from "@chipin/contracts";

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
  signal?: AbortSignal;
}

/** Browser-side fetch helper. Throws ApiRequestError on failure. */
export async function apiClient<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const url = new URL(`/api${path.startsWith("/") ? path : `/${path}`}`, window.location.origin);
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const result = await fetch(url, {
    method: options.method ?? "GET",
    headers: {
      "content-type": "application/json",
      ...(options.bearer ? { authorization: `Bearer ${options.bearer}` } : {}),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    credentials: "same-origin",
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

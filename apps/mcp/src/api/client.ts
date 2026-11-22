export interface ApiQuery {
  [key: string]: string | number | boolean | undefined | null;
}

export interface ApiRequest {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** Path under /api, e.g. "/groups". */
  path: string;
  query?: ApiQuery;
  body?: unknown;
}

export class WebApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "WebApiError";
  }
}

/**
 * Thin HTTP client for the ChipIn web REST API. Tool handlers never touch the ledger/group
 * use-cases directly: they call web with the agent's bearer token so all authorization stays in
 * one place.
 */
export class WebApiClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  get<T>(path: string, query?: ApiQuery): Promise<T> {
    return this.request<T>({ method: "GET", path, query });
  }

  post<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>({ method: "POST", path, body });
  }

  patch<T>(path: string, body?: unknown): Promise<T> {
    return this.request<T>({ method: "PATCH", path, body });
  }

  delete<T>(path: string): Promise<T> {
    return this.request<T>({ method: "DELETE", path });
  }

  private async request<T>(request: ApiRequest): Promise<T> {
    const url = new URL(`/api${request.path.startsWith("/") ? request.path : `/${request.path}`}`, this.baseUrl);
    for (const [key, value] of Object.entries(request.query ?? {})) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
    let response: Response;
    try {
      response = await fetch(url, {
        method: request.method,
        headers: {
          accept: "application/json",
          authorization: `Bearer ${this.token}`,
          ...(request.body === undefined ? {} : { "content-type": "application/json" }),
        },
        body: request.body === undefined ? undefined : JSON.stringify(request.body),
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "network error";
      throw new WebApiError(502, "bad_gateway", `ChipIn API is unreachable: ${reason}`);
    }
    const text = await response.text();
    const payload = text ? safeJson(text) : null;
    if (!response.ok) {
      const apiError = payload as { error?: { code?: string; message?: string } } | null;
      throw new WebApiError(
        response.status,
        apiError?.error?.code ?? "server_error",
        apiError?.error?.message ?? `ChipIn API returned ${response.status}`,
      );
    }
    return payload as T;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

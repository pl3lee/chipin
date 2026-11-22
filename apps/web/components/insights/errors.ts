import { ApiRequestError } from "@/lib/api-client";

export interface SurfaceError {
  message: string;
  proRequired: boolean;
  unauthorized: boolean;
  code: string | null;
}

/** Normalise an API failure so every surface shows the same wording and the same 401/402 policy. */
export function describeError(error: unknown): SurfaceError {
  if (error instanceof ApiRequestError) {
    return {
      message: error.message,
      proRequired: error.code === "pro_required",
      unauthorized: error.status === 401 || error.code === "unauthorized",
      code: error.code,
    };
  }
  if (error instanceof Error) {
    return { message: error.message, proRequired: false, unauthorized: false, code: null };
  }
  return { message: "Something went wrong", proRequired: false, unauthorized: false, code: null };
}

/** 401 → /login, preserving where the person was. */
export function redirectToLogin(): void {
  if (typeof window === "undefined") return;
  const next = encodeURIComponent(window.location.pathname + window.location.search);
  window.location.assign(`/login?next=${next}`);
}

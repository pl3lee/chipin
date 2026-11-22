"use server";

import type { ActivityEventDTO, Page } from "@chipin/contracts";
import { apiFetch, errorMessage } from "@/lib/api";
import { ApiRequestError } from "@/lib/api";

export interface ActivityPageResult {
  items: ActivityEventDTO[];
  nextCursor: string | null;
  error: string | null;
  unauthorized: boolean;
}

/**
 * Cursor pagination for the global feed. Runs on the server so the browser never calls the API for
 * reads — the client only re-renders what this action returns.
 */
export async function loadActivityPage(cursor: string | null): Promise<ActivityPageResult> {
  try {
    const page = await apiFetch<Page<ActivityEventDTO>>("/activity", {
      query: { cursor: cursor ?? undefined, limit: 25 },
    });
    return { items: page.items, nextCursor: page.nextCursor, error: null, unauthorized: false };
  } catch (error) {
    return {
      items: [],
      nextCursor: null,
      error: errorMessage(error),
      unauthorized: error instanceof ApiRequestError && (error.status === 401 || error.code === "unauthorized"),
    };
  }
}

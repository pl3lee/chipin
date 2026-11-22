import "server-only";
import { cache } from "react";
import type {
  CategoryDTO,
  ExpenseDTO,
  ExpenseSummaryDTO,
  GroupDetailDTO,
  GroupSummaryDTO,
  InsightsDTO,
  Page,
} from "@chipin/contracts";
import { apiFetch } from "@/lib/api";
import { asItems, asPage, readBalances, type BalancesView } from "./types";

/**
 * Server-side reads for the ledger screens. Every helper degrades to an empty value instead of
 * throwing, so a section that cannot load still renders its empty state. Presence checks that
 * matter (group 404, expense 404) are done by the pages themselves.
 */
async function safe<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export type QueryValue = string | number | boolean | undefined | null;

export function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value ?? undefined;
}

export const getGroups = cache(async (): Promise<GroupSummaryDTO[]> => {
  const payload = await safe(() => apiFetch<unknown>("/groups"));
  return asItems<GroupSummaryDTO>(payload, "groups");
});

export const getGroup = cache(async (id: string): Promise<GroupDetailDTO | null> => {
  return safe(() => apiFetch<GroupDetailDTO>("/groups/" + encodeURIComponent(id)));
});

export const getCategories = cache(async (): Promise<CategoryDTO[]> => {
  const payload = await safe(() => apiFetch<unknown>("/categories"));
  return asItems<CategoryDTO>(payload, "categories");
});

export interface ExpenseQuery {
  groupId?: string;
  scope?: "all" | "group" | "friends";
  categoryId?: string;
  memberId?: string;
  from?: string;
  to?: string;
  q?: string;
  cursor?: string;
  limit?: number;
  includeDeleted?: boolean;
}

export async function getExpenses(query: ExpenseQuery = {}): Promise<Page<ExpenseSummaryDTO>> {
  const payload = await safe(() =>
    apiFetch<unknown>("/expenses", {
      query: {
        groupId: query.groupId,
        scope: query.scope,
        categoryId: query.categoryId,
        // Not in expenseQuerySchema yet; the ledger API can adopt it without a UI change.
        memberId: query.memberId,
        from: query.from,
        to: query.to,
        q: query.q,
        cursor: query.cursor,
        limit: query.limit ?? 25,
        includeDeleted: query.includeDeleted,
      },
    }),
  );
  return asPage<ExpenseSummaryDTO>(payload);
}

export const getExpense = cache(async (id: string): Promise<ExpenseDTO | null> => {
  return safe(() => apiFetch<ExpenseDTO>("/expenses/" + encodeURIComponent(id)));
});

export const getBalances = cache(async (groupId: string | undefined, fallbackCurrency = "USD"): Promise<BalancesView | null> => {
  const payload = await safe(() => apiFetch<unknown>("/balances", { query: { groupId } }));
  if (!payload) return null;
  return readBalances(payload, fallbackCurrency);
});

/** `series` is only a stable cache key (React cache compares args by identity for objects). */
export const getInsights = cache(async (series: string, params: Record<string, QueryValue>): Promise<InsightsDTO | null> => {
  void series;
  return safe(() => apiFetch<InsightsDTO>("/insights", { query: params }));
});

export interface GroupCardData {
  group: GroupSummaryDTO;
  detail: GroupDetailDTO | null;
}

/**
 * Group summaries plus (for the first few active groups) their detail, which is the only place
 * that carries membersPreview. Bounded so a large account cannot fan out into 100 requests.
 */
export const getGroupCards = cache(async (maxDetails = 6): Promise<GroupCardData[]> => {
  const groups = await getGroups();
  const active = groups.filter((group) => !group.archivedAt).slice(0, maxDetails);
  const details = await Promise.all(active.map((group) => getGroup(group.id)));
  const byId = new Map<string, GroupDetailDTO>();
  for (const detail of details) if (detail) byId.set(detail.id, detail);
  return groups.map((group) => ({ group, detail: byId.get(group.id) ?? null }));
});

/** YYYY-MM-DD for a date input, in local time. */
export function toDateInput(value: string | Date | null | undefined): string {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return year + "-" + month + "-" + day;
}

export function startOfDayIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value + "T00:00:00");
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function endOfDayIso(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value + "T23:59:59.999");
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

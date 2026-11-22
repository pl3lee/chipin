import { z } from "zod";
import type { CategoryDTO, ExpenseSummaryDTO } from "./expenses";

export const insightsQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  groupId: z.string().uuid().optional(),
  currency: z.string().length(3).optional(),
});
export type InsightsQuery = z.infer<typeof insightsQuerySchema>;

export interface InsightsDTO {
  from: string;
  to: string;
  currency: string;
  totalMinor: number;
  previousTotalMinor: number;
  deltaPct: number | null;
  averagePerDayMinor: number;
  count: number;
  byCategory: { category: CategoryDTO | null; amountMinor: number; share: number }[];
  byMonth: { month: string; amountMinor: number }[];
  byGroup: { groupId: string; name: string; emoji: string; amountMinor: number }[];
  byMember: { memberId: string; name: string; avatarColor: string; amountMinor: number }[];
  topExpenses: ExpenseSummaryDTO[];
}

export const createBudgetSchema = z.object({
  name: z.string().trim().min(1).max(80).default("Budget"),
  groupId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  period: z.enum(["weekly", "monthly", "yearly"]).default("monthly"),
  startsOn: z.string().optional(),
});
export type CreateBudgetInput = z.infer<typeof createBudgetSchema>;

export interface BudgetDTO {
  id: string;
  name: string;
  groupId: string | null;
  groupName: string | null;
  category: CategoryDTO | null;
  amountMinor: number;
  currency: string;
  period: "weekly" | "monthly" | "yearly";
  spentMinor: number;
  remainingMinor: number;
  pctUsed: number;
  pacePct: number | null;
  startsOn: string;
}

export const createCategorySchema = z.object({
  name: z.string().trim().min(1).max(60),
  icon: z.string().max(40).default("receipt"),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1f7a5a"),
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const createSavedSearchSchema = z.object({
  name: z.string().trim().min(1).max(60),
  query: z.record(z.string(), z.unknown()),
});

export interface SavedSearchDTO {
  id: string;
  name: string;
  query: Record<string, unknown>;
  createdAt: string;
}

export interface CurrencyRateDTO {
  base: string;
  quote: string;
  rate: number;
  asOf: string;
}

export interface RecurringDTO {
  id: string;
  groupId: string | null;
  groupName: string | null;
  description: string;
  amountMinor: number;
  currency: string;
  category: CategoryDTO | null;
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  scheduleLabel: string;
  nextRunAt: string;
  endDate: string | null;
  paused: boolean;
  lastRunAt: string | null;
}

export interface ActivityEventDTO {
  id: string;
  type: string;
  actor: { id: string; name: string; avatarColor: string } | null;
  groupId: string | null;
  groupName: string | null;
  expenseId: string | null;
  data: Record<string, unknown>;
  summary: string;
  createdAt: string;
}

export interface NotificationDTO {
  id: string;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

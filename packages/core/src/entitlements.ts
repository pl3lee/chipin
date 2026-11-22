import type { Entitlements, UserDTO } from "@chipin/contracts";
import { proRequired } from "./errors";

export type Plan = "free" | "pro";

const FREE: Entitlements["limits"] = {
  maxGroups: 5,
  dailyExpenseLimit: 15,
  maxMembersPerGroup: 10,
  canUseCharts: false,
  canUseBudgets: false,
  canUseRecurring: false,
  canUseMultiCurrency: false,
  canUseAttachments: false,
  canUseCustomCategories: false,
  canExport: false,
  canUseReminders: false,
  canUseSavedSearches: false,
};

const PRO: Entitlements["limits"] = {
  maxGroups: 10_000,
  dailyExpenseLimit: 10_000,
  maxMembersPerGroup: 500,
  canUseCharts: true,
  canUseBudgets: true,
  canUseRecurring: true,
  canUseMultiCurrency: true,
  canUseAttachments: true,
  canUseCustomCategories: true,
  canExport: true,
  canUseReminders: true,
  canUseSavedSearches: true,
};

export function limitsFor(plan: Plan): Entitlements["limits"] {
  return plan === "pro" ? PRO : FREE;
}

export function buildEntitlements(input: {
  plan: Plan;
  groups: number;
  expensesToday: number;
}): Entitlements {
  return {
    plan: input.plan,
    limits: limitsFor(input.plan),
    usage: { groups: input.groups, expensesToday: input.expensesToday },
  };
}

export type ProFeature =
  | "canUseCharts"
  | "canUseBudgets"
  | "canUseRecurring"
  | "canUseMultiCurrency"
  | "canUseAttachments"
  | "canUseCustomCategories"
  | "canExport"
  | "canUseReminders"
  | "canUseSavedSearches";

const LABELS: Record<ProFeature, string> = {
  canUseCharts: "Insights and charts",
  canUseBudgets: "Budgets",
  canUseRecurring: "Recurring expenses",
  canUseMultiCurrency: "Multiple currencies",
  canUseAttachments: "Receipt attachments",
  canUseCustomCategories: "Custom categories",
  canExport: "Export",
  canUseReminders: "Reminders",
  canUseSavedSearches: "Saved searches",
};

export function requirePro(user: Pick<UserDTO, "plan">, feature: ProFeature): void {
  if (user.plan === "pro") return;
  if (limitsFor(user.plan)[feature]) return;
  throw proRequired(LABELS[feature]);
}

export function hasPro(user: Pick<UserDTO, "plan">, feature: ProFeature): boolean {
  return limitsFor(user.plan)[feature];
}

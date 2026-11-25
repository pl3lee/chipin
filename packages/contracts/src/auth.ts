import { z } from "zod";
import type { UserSummary } from "./common";

export const updateProfileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  defaultCurrency: z.string().length(3).optional(),
  locale: z.string().max(20).optional(),
  timezone: z.string().max(60).optional(),
  simplifyDebts: z.boolean().optional(),
  defaultSplitMethod: z.enum(["equal", "shares", "percent", "exact", "adjustment", "itemized"]).optional(),
  avatarColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  notificationPrefs: z
    .object({
      expenseAdded: z.boolean().optional(),
      expenseEdited: z.boolean().optional(),
      expenseDeleted: z.boolean().optional(),
      comments: z.boolean().optional(),
      settlement: z.boolean().optional(),
      groupInvite: z.boolean().optional(),
      weeklyDigest: z.boolean().optional(),
      reminders: z.boolean().optional(),
    })
    .optional(),
});
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export interface Entitlements {
  plan: "free" | "pro";
  limits: {
    maxGroups: number;
    dailyExpenseLimit: number;
    maxMembersPerGroup: number;
    canUseCharts: boolean;
    canUseBudgets: boolean;
    canUseRecurring: boolean;
    canUseMultiCurrency: boolean;
    canUseAttachments: boolean;
    canUseCustomCategories: boolean;
    canExport: boolean;
    canUseReminders: boolean;
    canUseSavedSearches: boolean;
  };
  usage: { groups: number; expensesToday: number };
}

export interface UserDTO extends UserSummary {
  /** Null for accounts created in simple (username-only) auth mode. */
  email: string | null;
  /** Login handle; null for accounts created before usernames existed or via email signup. */
  username: string | null;
  emailVerified: boolean;
  defaultCurrency: string;
  locale: string;
  timezone: string;
  plan: "free" | "pro";
  proSince: string | null;
  simplifyDebts: boolean;
  defaultSplitMethod: "equal" | "shares" | "percent" | "exact" | "adjustment" | "itemized";
  notificationPrefs: Record<string, boolean>;
  createdAt: string;
}

export interface SessionResponse {
  user: UserDTO;
  entitlements: Entitlements;
}

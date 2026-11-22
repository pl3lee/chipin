import { z } from "zod";
import type { UserSummary } from "./common";

export const registerSchema = z.object({
  name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(200),
  inviteToken: z.string().optional(),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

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

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(200),
});

export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email() });
export const resetPasswordSchema = z.object({ token: z.string().min(10), password: z.string().min(8).max(200) });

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
  email: string;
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

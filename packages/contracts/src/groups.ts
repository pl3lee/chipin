import { z } from "zod";
import type { MemberRef } from "./common";

export const splitMethodSchema = z.enum(["equal", "shares", "percent", "exact", "adjustment", "itemized"]);
export type SplitMethod = z.infer<typeof splitMethodSchema>;

export const groupTypeSchema = z.enum(["trip", "house", "couple", "other"]);

export const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(120),
  emoji: z.string().max(16).optional(),
  coverColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  type: groupTypeSchema.default("other"),
  currency: z.string().length(3).optional(),
  simplifyDebts: z.boolean().optional(),
  defaultSplitMethod: splitMethodSchema.optional(),
  memberEmails: z.array(z.string().trim().toLowerCase().email()).max(50).optional(),
});
export type CreateGroupInput = z.infer<typeof createGroupSchema>;

export const updateGroupSchema = createGroupSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateGroupInput = z.infer<typeof updateGroupSchema>;

export const addMemberSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().optional(),
    userId: z.string().uuid().optional(),
    guestName: z.string().trim().min(1).max(80).optional(),
    role: z.enum(["owner", "admin", "member"]).optional(),
  })
  .refine((v) => Boolean(v.email || v.userId || v.guestName), { message: "email, userId or guestName is required" });
export type AddMemberInput = z.infer<typeof addMemberSchema>;

export const updateMemberSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  role: z.enum(["owner", "admin", "member"]).optional(),
});

export interface TransferDTO {
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  currency: string;
}

export interface GroupMemberDTO extends MemberRef {
  role: "owner" | "admin" | "member";
  joinedAt: string;
  isActive: boolean;
  balanceMinor: number;
}

export interface GroupSummaryDTO {
  id: string;
  name: string;
  emoji: string;
  coverColor: string;
  type: "trip" | "house" | "couple" | "other";
  currency: string;
  simplifyDebts: boolean;
  defaultSplitMethod: SplitMethod;
  memberCount: number;
  myBalanceMinor: number;
  lastActivityAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface GroupDetailDTO extends GroupSummaryDTO {
  members: GroupMemberDTO[];
  membersPreview: MemberRef[];
  balances: { memberId: string; amountMinor: number; currency: string }[];
  suggestedSettlements: TransferDTO[];
  totals: { totalMinor: number; thisMonthMinor: number; currency: string; expenseCount: number };
}

export interface GroupInviteDTO {
  url: string;
  expiresAt: string;
}

export interface JoinGroupResponse {
  group: GroupSummaryDTO;
}

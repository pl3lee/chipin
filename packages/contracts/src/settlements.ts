import { z } from "zod";
import type { MemberRef, UserSummary } from "./common";

export const settlementMethodSchema = z.enum(["cash", "bank", "venmo", "paypal", "wise", "other"]);

export const createSettlementSchema = z.object({
  groupId: z.string().uuid().nullable().optional(),
  fromMemberId: z.string().uuid(),
  toMemberId: z.string().uuid(),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  fxRate: z.number().positive().optional(),
  settledAt: z.string().datetime({ offset: true }).optional(),
  method: settlementMethodSchema.default("cash"),
  note: z.string().max(500).nullable().optional(),
});
export type CreateSettlementInput = z.infer<typeof createSettlementSchema>;

export interface SettlementDTO {
  id: string;
  groupId: string | null;
  groupName: string | null;
  from: MemberRef;
  to: MemberRef;
  amountMinor: number;
  currency: string;
  baseAmountMinor: number;
  baseCurrency: string;
  settledAt: string;
  method: "cash" | "bank" | "venmo" | "paypal" | "wise" | "other";
  note: string | null;
  createdBy: UserSummary | null;
  createdAt: string;
}

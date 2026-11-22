import { z } from "zod";
import type { MemberRef, UserSummary } from "./common";
import { splitMethodSchema } from "./groups";

export const payerInputSchema = z.object({
  memberId: z.string().uuid(),
  amountMinor: z.number().int().safe(),
});

export const shareInputSchema = z.object({
  memberId: z.string().uuid(),
  /** exact/share/percent weight, depending on the split method */
  weight: z.number().finite().optional(),
  amountMinor: z.number().int().safe().optional(),
  checked: z.boolean().optional(),
});

export const itemInputSchema = z.object({
  id: z.string().optional(),
  name: z.string().trim().min(1).max(120),
  amountMinor: z.number().int().safe(),
  quantity: z.number().positive().optional(),
  sharedBy: z.array(z.string().uuid()).default([]),
});

export const createExpenseSchema = z.object({
  groupId: z.string().uuid().nullable().optional(),
  description: z.string().trim().min(1).max(200),
  amountMinor: z.number().int().positive(),
  currency: z.string().length(3),
  /** 1 unit of the given currency equals fxRate units of the group/owner currency */
  fxRate: z.number().positive().optional(),
  spentAt: z.string().datetime({ offset: true }).optional(),
  categoryId: z.string().uuid().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  reimbursable: z.boolean().optional(),
  splitMethod: splitMethodSchema,
  payers: z.array(payerInputSchema).min(1),
  shares: z.array(shareInputSchema).min(1),
  items: z.array(itemInputSchema).optional(),
  attachmentIds: z.array(z.string().uuid()).optional(),
  recurring: z
    .object({
      frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
      interval: z.number().int().min(1).max(365).default(1),
      endDate: z.string().datetime({ offset: true }).nullable().optional(),
    })
    .optional(),
});
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export const updateExpenseSchema = createExpenseSchema.partial().extend({
  description: z.string().trim().min(1).max(200).optional(),
  amountMinor: z.number().int().positive().optional(),
  currency: z.string().length(3).optional(),
  splitMethod: splitMethodSchema.optional(),
  payers: z.array(payerInputSchema).min(1).optional(),
  shares: z.array(shareInputSchema).min(1).optional(),
  restore: z.boolean().optional(),
});
export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;

export const expenseQuerySchema = z.object({
  groupId: z.string().uuid().optional(),
  scope: z.enum(["all", "group", "friends"]).optional(),
  categoryId: z.string().uuid().optional(),
  /** Only expenses this group member paid for or shared in. */
  memberId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  q: z.string().max(200).optional(),
  minAmountMinor: z.coerce.number().int().optional(),
  maxAmountMinor: z.coerce.number().int().optional(),
  includeDeleted: z.coerce.boolean().optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type ExpenseQuery = z.infer<typeof expenseQuerySchema>;

export interface ExpensePayerDTO {
  member: MemberRef;
  amountMinor: number;
}

export interface ExpenseShareDTO {
  member: MemberRef;
  amountMinor: number;
  weight: number;
  checked: boolean;
}

export interface ExpenseItemDTO {
  id: string;
  name: string;
  amountMinor: number;
  quantity: number;
  sharedBy: MemberRef[];
  perMemberMinor: Record<string, number>;
}

export interface CategoryDTO {
  id: string;
  name: string;
  icon: string;
  color: string;
  isSystem: boolean;
}

export interface AttachmentDTO {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
}

export interface ExpenseCommentDTO {
  id: string;
  user: UserSummary | null;
  body: string;
  createdAt: string;
  deleted: boolean;
}

export interface ExpenseDTO {
  id: string;
  groupId: string | null;
  groupName: string | null;
  description: string;
  amountMinor: number;
  currency: string;
  fxRate: string;
  baseAmountMinor: number;
  baseCurrency: string;
  category: CategoryDTO | null;
  spentAt: string;
  notes: string | null;
  reimbursable: boolean;
  splitMethod: "equal" | "shares" | "percent" | "exact" | "adjustment" | "itemized";
  createdBy: UserSummary | null;
  payers: ExpensePayerDTO[];
  shares: ExpenseShareDTO[];
  items: ExpenseItemDTO[];
  attachments: AttachmentDTO[];
  commentCount: number;
  comments?: ExpenseCommentDTO[];
  recurringId: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Convenience for list rendering: the signed-in user's net position. */
  myShareMinor?: number;
}

export interface ExpenseSummaryDTO {
  id: string;
  groupId: string | null;
  groupName: string | null;
  description: string;
  amountMinor: number;
  currency: string;
  category: CategoryDTO | null;
  spentAt: string;
  paidBy: MemberRef[];
  myShareMinor: number;
  commentCount: number;
  attachmentCount: number;
  deletedAt: string | null;
}

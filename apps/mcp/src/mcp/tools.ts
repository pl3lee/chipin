import { z } from "zod";
import {
  addMemberSchema,
  createExpenseSchema,
  createGroupSchema,
  createSettlementSchema,
  updateExpenseSchema,
} from "@chipin/contracts";
import type { WebApiClient } from "../api/client";

export type ToolScope = "chipin.read" | "chipin.write";

export interface ToolContext {
  api: WebApiClient;
  actor: {
    userId: string;
    registrationId: string | null;
    scopes: string[];
  };
}

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  scope: ToolScope;
  inputSchema: z.ZodRawShape;
  handler: (input: Record<string, any>, ctx: ToolContext) => Promise<unknown>;
}

const groupId = z.string().uuid().describe("Group id (uuid).");
const expenseId = z.string().uuid().describe("Expense id (uuid).");
const currency = z.string().length(3).describe("ISO-4217 currency code, e.g. USD.");
const amountMinor = z.number().int().positive().describe("Amount in minor units (cents), integer.");
const cursor = z.string().optional().describe("Opaque pagination cursor from a previous page.");
const limit = z.number().int().min(1).max(100).optional().describe("Page size, 1-100 (default 25).");

function compact(query: Record<string, unknown>): Record<string, string | number | boolean | undefined> {
  const out: Record<string, string | number | boolean | undefined> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out[key] = value;
  }
  return out;
}

export const TOOLS: ToolDefinition[] = [
  {
    name: "whoami",
    title: "Who am I",
    description:
      "Return the ChipIn user this agent acts for, the agent connection id, and the scopes on the current token.",
    scope: "chipin.read",
    inputSchema: {},
    handler: (_input, ctx) => ctx.api.get("/agents/me"),
  },
  {
    name: "list_groups",
    title: "List groups",
    description: "List the groups the acting user belongs to, with their balances and last activity.",
    scope: "chipin.read",
    inputSchema: { cursor, limit },
    handler: (input, ctx) => ctx.api.get("/groups", compact(input)),
  },
  {
    name: "get_group",
    title: "Get a group",
    description:
      "Full group detail: members (with member ids), balances, suggested settlements and totals. Call this before creating an expense: member ids can change when a guest is reconciled to a real account, so never reuse cached ids.",
    scope: "chipin.read",
    inputSchema: { groupId },
    handler: (input, ctx) => ctx.api.get(`/groups/${input.groupId}`),
  },
  {
    name: "create_group",
    title: "Create a group",
    description: "Create a shared-expense group. Optional member emails invite existing ChipIn users.",
    scope: "chipin.write",
    inputSchema: createGroupSchema.shape,
    handler: (input, ctx) => ctx.api.post("/groups", input),
  },
  {
    name: "add_group_member",
    title: "Add a group member",
    description:
      "Add a member to a group by email, userId, or guestName (a person without a ChipIn account).",
    scope: "chipin.write",
    inputSchema: {
      groupId,
      email: addMemberSchema.shape.email.describe("Email of an existing ChipIn user to add."),
      userId: addMemberSchema.shape.userId.describe("User id of an existing ChipIn user."),
      guestName: addMemberSchema.shape.guestName.describe("Name for a guest who has no account."),
      role: z.enum(["owner", "admin", "member"]).optional(),
    },
    handler: (input, ctx) => {
      const { groupId: id, ...body } = input;
      return ctx.api.post(`/groups/${id}/members`, body);
    },
  },
  {
    name: "list_expenses",
    title: "List expenses",
    description: "List expenses visible to the acting user, newest first. Filter by group, text or date range.",
    scope: "chipin.read",
    inputSchema: {
      groupId: groupId.optional(),
      q: z.string().max(200).optional().describe("Free-text search over description and notes."),
      from: z.string().optional().describe("ISO date/time lower bound (inclusive)."),
      to: z.string().optional().describe("ISO date/time upper bound (inclusive)."),
      categoryId: z.string().uuid().optional(),
      minAmountMinor: z.number().int().optional(),
      maxAmountMinor: z.number().int().optional(),
      includeDeleted: z.boolean().optional(),
      cursor,
      limit,
    },
    handler: (input, ctx) => ctx.api.get("/expenses", compact(input)),
  },
  {
    name: "get_expense",
    title: "Get an expense",
    description: "Full expense detail: payers, shares, items, attachments and comments.",
    scope: "chipin.read",
    inputSchema: { expenseId },
    handler: (input, ctx) => ctx.api.get(`/expenses/${input.expenseId}`),
  },
  {
    name: "create_expense",
    title: "Create an expense",
    description:
      "Create a balanced expense: sum(payers.amountMinor) must equal amountMinor, and shares must allocate the same total. Call get_group immediately before this to read fresh member ids (guest reconciliation can change them). Split methods: equal, shares, percent, exact, adjustment, itemized.",
    scope: "chipin.write",
    inputSchema: createExpenseSchema.shape,
    handler: (input, ctx) => ctx.api.post("/expenses", input),
  },
  {
    name: "update_expense",
    title: "Update an expense",
    description:
      "Patch an expense. Any amount or split change must keep the expense balanced. Set restore=true to undo a soft delete.",
    scope: "chipin.write",
    inputSchema: { expenseId, ...updateExpenseSchema.shape },
    handler: (input, ctx) => {
      const { expenseId: id, ...body } = input;
      return ctx.api.patch(`/expenses/${id}`, body);
    },
  },
  {
    name: "delete_expense",
    title: "Delete an expense",
    description: "Soft-delete an expense. It disappears from balances and lists but stays recoverable.",
    scope: "chipin.write",
    inputSchema: { expenseId },
    handler: (input, ctx) => ctx.api.delete(`/expenses/${input.expenseId}`),
  },
  {
    name: "add_comment",
    title: "Comment on an expense",
    description: "Add a comment to an expense thread.",
    scope: "chipin.write",
    inputSchema: { expenseId, body: z.string().trim().min(1).max(2000) },
    handler: (input, ctx) => ctx.api.post(`/expenses/${input.expenseId}/comments`, { body: input.body }),
  },
  {
    name: "get_balances",
    title: "Get balances",
    description: "Who owes whom: per-group balances, or the acting user's global position when groupId is omitted.",
    scope: "chipin.read",
    inputSchema: { groupId: groupId.optional() },
    handler: (input, ctx) => ctx.api.get("/balances", compact({ groupId: input.groupId })),
  },
  {
    name: "simplify_debts",
    title: "Simplify debts",
    description:
      "Minimum-transfer settlement plan for a group: turns the group's balances into the fewest payments.",
    scope: "chipin.read",
    inputSchema: { groupId },
    handler: async (input, ctx) => {
      const detail = await ctx.api.get<{
        id: string;
        name: string;
        currency: string;
        balances: unknown[];
        suggestedSettlements: unknown[];
      }>(`/groups/${input.groupId}`);
      return {
        groupId: detail.id,
        name: detail.name,
        currency: detail.currency,
        balances: detail.balances,
        transfers: detail.suggestedSettlements,
      };
    },
  },
  {
    name: "list_settlements",
    title: "List settlements",
    description: "Recorded payments between members, newest first. Filter by group.",
    scope: "chipin.read",
    inputSchema: { groupId: groupId.optional(), cursor, limit },
    handler: (input, ctx) => ctx.api.get("/settlements", compact(input)),
  },
  {
    name: "create_settlement",
    title: "Record a settlement",
    description:
      "Record a payment from one member to another (cash, bank, venmo, paypal, wise, other). Amounts are minor units.",
    scope: "chipin.write",
    inputSchema: createSettlementSchema.shape,
    handler: (input, ctx) => ctx.api.post("/settlements", input),
  },
  {
    name: "get_insights",
    title: "Get spending insights",
    description: "Spend totals, category/month/member breakdowns, top expenses and period-over-period delta.",
    scope: "chipin.read",
    inputSchema: {
      from: z.string().optional(),
      to: z.string().optional(),
      groupId: groupId.optional(),
      currency,
    },
    handler: (input, ctx) => ctx.api.get("/insights", compact(input)),
  },
  {
    name: "search_expenses",
    title: "Search expenses",
    description: "Search expenses by text, group, date range and amount range.",
    scope: "chipin.read",
    inputSchema: {
      q: z.string().trim().min(1).max(200).describe("Search text."),
      groupId: groupId.optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      minAmountMinor: z.number().int().optional(),
      maxAmountMinor: z.number().int().optional(),
      limit,
    },
    handler: (input, ctx) => ctx.api.get("/search", compact(input)),
  },
  {
    name: "list_recurring",
    title: "List recurring expenses",
    description: "Recurring expense schedules with their next run date and paused state (Pro feature).",
    scope: "chipin.read",
    inputSchema: {},
    handler: (_input, ctx) => ctx.api.get("/recurring"),
  },
  {
    name: "create_recurring",
    title: "Create a recurring expense",
    description:
      "Create a recurring expense from a balanced expense template (Pro feature). frequency: daily | weekly | monthly | yearly.",
    scope: "chipin.write",
    inputSchema: {
      groupId: z.string().uuid().optional(),
      description: z.string().trim().min(1).max(200),
      amountMinor,
      currency,
      splitMethod: createExpenseSchema.shape.splitMethod,
      payers: createExpenseSchema.shape.payers,
      shares: createExpenseSchema.shape.shares,
      categoryId: z.string().uuid().nullable().optional(),
      notes: z.string().max(4000).nullable().optional(),
      frequency: z.enum(["daily", "weekly", "monthly", "yearly"]),
      interval: z.number().int().min(1).max(365).optional().describe("Every N periods (default 1)."),
      endDate: z.string().datetime({ offset: true }).nullable().optional(),
    },
    handler: (input, ctx) => ctx.api.post("/recurring", input),
  },
  {
    name: "get_budget_status",
    title: "Get budget status",
    description: "Budget progress: spent vs limit, remaining and pace for each budget (Pro feature).",
    scope: "chipin.read",
    inputSchema: {},
    handler: (_input, ctx) => ctx.api.get("/budgets"),
  },
  {
    name: "list_activity",
    title: "List activity",
    description: "Recent activity feed entries, globally or for one group.",
    scope: "chipin.read",
    inputSchema: { groupId: groupId.optional(), cursor, limit },
    handler: (input, ctx) => {
      if (input.groupId) {
        return ctx.api.get(`/groups/${input.groupId}/activity`, compact({ cursor: input.cursor, limit: input.limit }));
      }
      return ctx.api.get("/activity", compact({ cursor: input.cursor, limit: input.limit }));
    },
  },
];

export const WRITE_TOOLS = new Set(TOOLS.filter((tool) => tool.scope === "chipin.write").map((tool) => tool.name));

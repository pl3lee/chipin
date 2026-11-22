import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { insertAgentEvent } from "@chipin/core/agent-auth";
import { WebApiError } from "../api/client";
import { TOOLS, type ToolContext, type ToolDefinition } from "./tools";

type ToolResult = {
  content: { type: "text"; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export const SERVER_INSTRUCTIONS = [
  "ChipIn is a shared-expenses service: groups hold members, expenses split money between them,",
  "and balances track who owes whom. All money values are integer minor units (cents) plus a",
  "3-letter currency code. Read tools require chipin.read; mutations require chipin.write.",
  "Call get_group before create_expense to learn the member ids, and keep every expense balanced:",
  "sum(payers) === amountMinor === sum(shares).",
].join(" ");

function textResult(data: unknown): ToolResult {
  const text = JSON.stringify(data ?? null, null, 2);
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return { content: [{ type: "text", text }], structuredContent: data as Record<string, unknown> };
  }
  return { content: [{ type: "text", text }] };
}

function errorResult(code: string, message: string, status?: number): ToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    structuredContent: { error: { code, message, ...(status ? { status } : {}) } },
  };
}

async function audit(ctx: ToolContext, tool: ToolDefinition, outcome: "ok" | "error", code?: string): Promise<void> {
  try {
    await insertAgentEvent({
      registrationId: ctx.actor.registrationId,
      userId: ctx.actor.userId,
      action: tool.scope === "chipin.write" ? "mcp.tool.write" : "mcp.tool.read",
      tool: tool.name,
      payload: { outcome, ...(code ? { code } : {}) },
    });
  } catch {
    // Auditing must never break a tool call.
  }
}

function registerTool(server: McpServer, tool: ToolDefinition, ctx: ToolContext): void {
  server.registerTool(
    tool.name,
    {
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: {
        readOnlyHint: tool.scope === "chipin.read",
        destructiveHint: tool.name === "delete_expense",
        idempotentHint: tool.scope === "chipin.read",
        openWorldHint: false,
      },
    },
    async (args: Record<string, unknown>) => {
      if (!ctx.actor.scopes.includes(tool.scope)) {
        await audit(ctx, tool, "error", "forbidden");
        return errorResult(
          "forbidden",
          `This agent token is missing the ${tool.scope} scope. Ask the user to claim the agent to upgrade its access.`,
          403,
        );
      }
      try {
        const data = await tool.handler((args ?? {}) as Record<string, any>, ctx);
        await audit(ctx, tool, "ok");
        return textResult(data);
      } catch (error) {
        if (error instanceof WebApiError) {
          await audit(ctx, tool, "error", error.code);
          return errorResult(error.code, error.message, error.status);
        }
        const message = error instanceof Error ? error.message : "Tool call failed";
        await audit(ctx, tool, "error", "server_error");
        return errorResult("server_error", message, 500);
      }
    },
  );
}

/**
 * A fresh MCP server per HTTP request: the transport is stateless and every request is
 * authenticated as the agent that owns the bearer token.
 */
export function buildMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    { name: "chipin", version: "1.0.0", title: "ChipIn" },
    { instructions: SERVER_INSTRUCTIONS },
  );

  for (const tool of TOOLS) registerTool(server, tool, ctx);

  server.registerResource(
    "group-summary",
    new ResourceTemplate("chipin://groups/{id}/summary", { list: undefined }),
    {
      title: "Group summary",
      description: "Compact JSON summary of one group: members, balances, suggested transfers and totals.",
      mimeType: "application/json",
    },
    async (uri, variables) => {
      if (!ctx.actor.scopes.includes("chipin.read")) {
        throw new Error("This agent token is missing the chipin.read scope.");
      }
      const id = String(variables.id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error("Group id must be a uuid.");
      const detail = await ctx.api.get<Record<string, unknown>>(`/groups/${id}`);
      const summary = {
        id: detail.id,
        name: detail.name,
        emoji: detail.emoji,
        currency: detail.currency,
        members: detail.members,
        balances: detail.balances,
        suggestedSettlements: detail.suggestedSettlements,
        totals: detail.totals,
      };
      return { contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(summary, null, 2) }] };
    },
  );

  server.registerPrompt(
    "split_a_bill",
    {
      title: "Split a bill",
      description: "Plan an expense split for a group, then create it with the create_expense tool.",
      argsSchema: {
        description: z.string().describe("What the expense was for."),
        amount: z.string().describe("Total amount, e.g. \"48.50\"."),
        currency: z.string().optional().describe("ISO currency code, defaults to the group/user currency."),
        groupId: z.string().optional().describe("Group to add the expense to."),
        participants: z.string().optional().describe("Comma-separated names or emails of the people involved."),
      },
    },
    (args) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: [
              `Split this bill in ChipIn: ${args.description} for ${args.amount} ${args.currency ?? ""}`.trim(),
              args.groupId ? `Group id: ${args.groupId}.` : "Pick the right group with list_groups first.",
              args.participants ? `Participants: ${args.participants}.` : "Use the group's current members.",
              "Steps: call get_group to read member ids and the currency, compute amounts in integer minor units,",
              "make sure sum(payers.amountMinor) === amountMinor === sum(shares.amountMinor),",
              "then call create_expense with splitMethod \"equal\" unless the user asked for another split.",
              "Report the resulting expense id and each member's share.",
            ].join(" "),
          },
        },
      ],
    }),
  );

  return server;
}

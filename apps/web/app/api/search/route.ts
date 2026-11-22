import type { NextRequest } from "next/server";
import { expenseQuerySchema } from "@chipin/contracts";
import { searchExpenses } from "@chipin/core/search";
import { json } from "@chipin/core";
import { handle, parseQuery, requireActor } from "../expenses/_lib/route";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  return handle(async () => {
    const actor = await requireActor(request);
    const query = parseQuery(expenseQuerySchema, request.nextUrl.searchParams);
    return json(
      200,
      await searchExpenses(actor, {
        q: query.q ?? null,
        groupId: query.groupId ?? null,
        categoryId: query.categoryId ?? null,
        memberId: query.memberId ?? null,
        includeDeleted: query.includeDeleted ?? false,
        from: query.from ?? null,
        to: query.to ?? null,
        minAmountMinor: query.minAmountMinor ?? null,
        maxAmountMinor: query.maxAmountMinor ?? null,
        cursor: query.cursor ?? null,
        limit: query.limit,
      }),
    );
  });
}

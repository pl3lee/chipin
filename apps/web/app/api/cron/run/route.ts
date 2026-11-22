import type { NextRequest } from "next/server";
import { unauthorized, json } from "@chipin/core";
import { runDueRecurring } from "@chipin/core/recurring";
import { emitSettlementReminders } from "@chipin/core/settlements";
import { handle } from "../../expenses/_lib/route";

export const dynamic = "force-dynamic";

/**
 * POST /api/cron/run — the scheduler entrypoint.
 * Requires x-cron-secret === process.env.CRON_SECRET. Creates due recurring expenses
 * idempotently, then emits settle-up reminders.
 */
export async function POST(request: NextRequest) {
  return handle(async () => {
    const secret = process.env.CRON_SECRET;
    const provided = request.headers.get("x-cron-secret");
    if (!secret || !provided || provided !== secret) throw unauthorized("Invalid cron secret");
    const now = new Date();
    const recurring = await runDueRecurring(now);
    const reminders = await emitSettlementReminders(now);
    return json(200, {
      ranAt: now.toISOString(),
      created: recurring.created,
      skipped: recurring.skipped,
      reminders: reminders.created,
    });
  });
}

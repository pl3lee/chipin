import { recurringExpenses } from "@chipin/db";
import type { Frequency } from "@chipin/domain";
import { recordActivity } from "../activity";
import { q, type Executor } from "../expenses/shared";
import { validationError } from "../errors";
import { assertRecurrence, nextRunAt } from "./schedule";

export interface InsertRecurringInput {
  groupId: string | null;
  createdBy: string;
  frequency: Frequency;
  interval: number;
  endDate: Date | null;
  template: Record<string, unknown>;
  anchor?: Date;
}

/**
 * Insert a recurring schedule and compute its first run. Called from both the recurring endpoints
 * and expense creation (one request can schedule a repeat), hence the executor parameter.
 */
export async function insertRecurringRow(executor: Executor, input: InsertRecurringInput): Promise<string> {
  const anchor = input.anchor ?? new Date();
  assertRecurrence({ frequency: input.frequency, interval: input.interval, anchor, endDate: input.endDate });
  const first = nextRunAt(
    { frequency: input.frequency, interval: input.interval, anchor, endDate: input.endDate },
    anchor,
  );
  if (!first) throw validationError("This recurrence has already ended", { endDate: "invalid" });

  const [row] = await q(executor)
    .insert(recurringExpenses)
    .values({
      groupId: input.groupId,
      createdBy: input.createdBy,
      template: input.template,
      frequency: input.frequency,
      interval: Math.max(1, Math.floor(input.interval || 1)),
      anchor,
      nextRunAt: first,
      endDate: input.endDate,
    })
    .returning({ id: recurringExpenses.id });
  if (!row) throw new Error("Failed to insert recurring expense");

  await recordActivity(executor, {
    groupId: input.groupId,
    actorId: input.createdBy,
    type: "recurring.created",
    data: {
      recurringId: row.id,
      groupId: input.groupId,
      description: typeof input.template.description === "string" ? input.template.description : null,
      frequency: input.frequency,
      interval: input.interval,
      nextRunAt: first.toISOString(),
    },
  });
  return row.id;
}

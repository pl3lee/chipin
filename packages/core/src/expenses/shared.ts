import { and, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import type { Database } from "@chipin/db";
import { MoneyError } from "@chipin/domain";
import { badRequest, validationError } from "../errors";

/** The transaction handle drizzle hands to a callback; shares the query surface with Database. */
export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

type Queryable = {
  select: Database["select"];
  insert: Database["insert"];
  update: Database["update"];
  delete: Database["delete"];
  execute: Database["execute"];
};

/** Either the pooled database or a transaction — every repo helper accepts both. */
export type Executor = Database | Tx;

/**
 * Narrow an executor to the query-builder surface. Drizzle types the tx handle separately from
 * the database even though both expose the same builders, so the cast is confined to this helper.
 */
export function q(executor: Executor): Queryable {
  return executor as unknown as Queryable;
}

export interface Cursor {
  /** ISO timestamp of the last row's sort key. */
  t: string;
  id: string;
}

/**
 * Encode a keyset cursor. Prefer passing the string produced by isoCursor(): Postgres timestamps
 * carry microseconds and a JS Date only keeps milliseconds, which would make a truncated cursor
 * skip rows.
 */
export function encodeCursor(value: Date | string, id: string): string {
  const t = typeof value === "string" ? value : value.toISOString();
  return Buffer.from(JSON.stringify({ t, id }), "utf8").toString("base64url");
}

/** Full-precision ISO-8601 timestamp for a timestamptz column, used as the cursor sort key. */
export function isoCursor(column: AnyColumn): SQL<string> {
  return sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
}

/** Keyset predicate for descending (timestamp, id) pagination. */
export function keysetBefore(
  atColumn: AnyColumn,
  idColumn: AnyColumn,
  cursor: Cursor | null,
): SQL | undefined {
  if (!cursor) return undefined;
  const at = sql`${cursor.t}::timestamptz`;
  return or(sql`${atColumn} < ${at}`, and(sql`${atColumn} = ${at}`, sql`${idColumn} < ${cursor.id}::uuid`));
}

export function decodeCursor(cursor: string | null | undefined): Cursor | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as Partial<Cursor>;
    if (typeof parsed.t !== "string" || typeof parsed.id !== "string") throw new Error("shape");
    if (!Number.isFinite(new Date(parsed.t).getTime())) throw new Error("date");
    return { t: parsed.t, id: parsed.id };
  } catch {
    throw badRequest("Invalid pagination cursor");
  }
}

/** Turn money-math failures into field-level validation errors instead of 500s. */
export function asValidation<T>(fn: () => T): T {
  try {
    return fn();
  } catch (error) {
    if (error instanceof MoneyError) throw validationError(error.message);
    throw error;
  }
}

/** Normalize an ISO timestamp coming off the wire. */
export function parseDate(value: string | Date | null | undefined, fallback: Date): Date {
  if (!value) return fallback;
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) throw badRequest(`Invalid date: ${String(value)}`);
  return date;
}

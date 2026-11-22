import { and, eq } from "drizzle-orm";
import type { CurrencyRateDTO } from "@chipin/contracts";
import { fxRates, type Database } from "@chipin/db";
import { convertMinor, minorUnitsFor } from "@chipin/domain";
import { getDb } from "../db";
import { badRequest } from "../errors";

/**
 * Exchange rates.
 *
 * The database is the cache of record: a pair younger than an hour is authoritative. When it is
 * missing or stale we ask open.er-api.com for the whole base table and upsert the pair we need.
 * The network is never touched at import time, and a failed refresh falls back to the stale rate
 * rather than breaking an expense.
 */

export const FX_RATE_TTL_MS = 60 * 60 * 1000;
const FX_ENDPOINT = "https://open.er-api.com/v6/latest";

export interface RateRecord {
  rate: number;
  asOf: Date;
}

export interface RateStore {
  read(base: string, quote: string): Promise<RateRecord | null>;
  write(base: string, quote: string, rate: number, asOf: Date, source?: string): Promise<void>;
}

export function dbRateStore(db: Database = getDb()): RateStore {
  return {
    async read(base, quote) {
      const [row] = await db
        .select()
        .from(fxRates)
        .where(and(eq(fxRates.base, base), eq(fxRates.quote, quote)))
        .limit(1);
      if (!row) return null;
      const rate = Number(row.rate);
      if (!Number.isFinite(rate) || rate <= 0) return null;
      return { rate, asOf: row.asOf };
    },
    async write(base, quote, rate, asOf, source = "open.er-api.com") {
      const value = rate.toFixed(8);
      await db
        .insert(fxRates)
        .values({ base, quote, rate: value, asOf, source, updatedAt: asOf })
        .onConflictDoUpdate({
          target: [fxRates.base, fxRates.quote],
          set: { rate: value, asOf, source, updatedAt: asOf },
        });
    },
  };
}

export interface RateProviderResponse {
  result?: string;
  rates?: Record<string, number>;
  ["error-type"]?: string;
}

export type RateTableFetcher = (base: string) => Promise<Record<string, number>>;

export function httpRateTableFetcher(fetchImpl: typeof fetch = fetch): RateTableFetcher {
  return async (base) => {
    const response = await fetchImpl(`${FX_ENDPOINT}/${base}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`FX provider returned ${response.status}`);
    const body = (await response.json()) as RateProviderResponse;
    if (!body.rates || typeof body.rates !== "object") throw new Error("FX provider returned no rates");
    return body.rates;
  };
}

/**
 * Process-local guards. Concurrent callers share one in-flight refresh (so a burst of dashboard
 * queries cannot race each other into "no rate available"), and a failed refresh is remembered for
 * a minute so a broken provider is not hammered once per request.
 */
const inflightByBase = new Map<string, Promise<number | null>>();
const failedAtByBase = new Map<string, number>();
const FX_FAILURE_COOLDOWN_MS = 60_000;

export interface GetRateOptions {
  store?: RateStore;
  fetcher?: RateTableFetcher;
  now?: Date;
  /** Set false in tests/jobs that must never touch the network. */
  allowNetwork?: boolean;
}

function normalize(code: string): string {
  const value = String(code ?? "").trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(value)) throw badRequest(`"${code}" is not a 3-letter currency code`);
  return value;
}

/**
 * The number of units of `to` that one unit of `from` buys.
 * Returns 1 for identical currencies without touching the store or the network.
 */
export async function getRate(from: string, to: string, options: GetRateOptions = {}): Promise<number> {
  const base = normalize(from);
  const quote = normalize(to);
  if (base === quote) return 1;

  const now = options.now ?? new Date();
  const store = options.store ?? dbRateStore();
  const allowNetwork = options.allowNetwork ?? true;

  const direct = await store.read(base, quote).catch(() => null);
  if (direct && now.getTime() - direct.asOf.getTime() < FX_RATE_TTL_MS) return direct.rate;

  const inverse = await store.read(quote, base).catch(() => null);
  const inverseRate =
    inverse && inverse.rate > 0 && now.getTime() - inverse.asOf.getTime() < FX_RATE_TTL_MS
      ? 1 / inverse.rate
      : null;
  if (inverseRate) return inverseRate;

  const fallback = direct?.rate ?? (inverse && inverse.rate > 0 ? 1 / inverse.rate : null);
  if (!allowNetwork) {
    if (fallback) return fallback;
    throw badRequest(`No exchange rate available for ${base}/${quote}`);
  }

  const failedAt = failedAtByBase.get(base);
  if (failedAt !== undefined && now.getTime() - failedAt < FX_FAILURE_COOLDOWN_MS) {
    if (fallback) return fallback;
    throw badRequest(`No exchange rate available for ${base}/${quote} right now`);
  }

  let pending = inflightByBase.get(base);
  if (!pending) {
    const fetcher = options.fetcher ?? httpRateTableFetcher();
    pending = (async () => {
      try {
        const table = await fetcher(base);
        const value = Number(table[quote]);
        if (!Number.isFinite(value) || value <= 0) {
          failedAtByBase.set(base, now.getTime());
          return null;
        }
        failedAtByBase.delete(base);
        await store.write(base, quote, value, now).catch(() => undefined);
        return value;
      } catch {
        failedAtByBase.set(base, now.getTime());
        return null;
      } finally {
        inflightByBase.delete(base);
      }
    })();
    inflightByBase.set(base, pending);
  }

  const rate = await pending;
  if (rate !== null) return rate;
  if (fallback) return fallback;
  throw badRequest(`Could not fetch an exchange rate for ${base}/${quote}. Try again in a minute.`);
}

/** Convert an integer minor-unit amount between currencies using the cached/refreshed rate. */
export async function convertBetween(
  amountMinor: number,
  from: string,
  to: string,
  options: GetRateOptions = {},
): Promise<number> {
  const base = normalize(from);
  const quote = normalize(to);
  if (base === quote) return amountMinor;
  const rate = await getRate(base, quote, options);
  return convertMinor(amountMinor, rate, {
    fromMinorUnits: minorUnitsFor(base),
    toMinorUnits: minorUnitsFor(quote),
  });
}

/** Persist an explicit rate (used by tests, admin tooling and the settings UI). */
export async function putRate(
  from: string,
  to: string,
  rate: number,
  options: { store?: RateStore; asOf?: Date } = {},
): Promise<void> {
  const base = normalize(from);
  const quote = normalize(to);
  if (!Number.isFinite(rate) || rate <= 0) throw badRequest("An exchange rate must be a positive number");
  const store = options.store ?? dbRateStore();
  await store.write(base, quote, rate, options.asOf ?? new Date(), "manual");
}

/** Shape of a fx_rates row for the API surface. */
export function toRateDTO(base: string, quote: string, rate: number, asOf: Date): CurrencyRateDTO {
  return { base, quote, rate, asOf: asOf.toISOString() };
}

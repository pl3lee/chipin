/** Calendar helpers that respect a user's timezone without pulling in a date library. */

export function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  const asUtc = Date.UTC(pick("year"), pick("month") - 1, pick("day"), pick("hour") % 24, pick("minute"), pick("second"));
  return asUtc - date.getTime();
}

/** Start of the current calendar day in the given IANA timezone. Falls back to UTC. */
export function startOfDayInZone(now: Date, timeZone: string): Date {
  let offset = 0;
  try {
    offset = zoneOffsetMs(now, timeZone);
  } catch {
    offset = 0;
  }
  const local = new Date(now.getTime() + offset);
  const midnightLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  return new Date(midnightLocal - offset);
}

/** YYYY-MM-DD for the given instant in the user's timezone. */
export function dayKey(now: Date, timeZone = "UTC"): string {
  return new Date(startOfDayInZone(now, timeZone)).toISOString().slice(0, 10);
}

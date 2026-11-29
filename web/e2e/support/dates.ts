import { formatScheduleDate } from "../../app/features/settings/recurring"

// The seed dates Rent on the first of the current UTC month and repeats it
// monthly, so the settings card names the first of the month after the one the
// suite runs in. Format with the app's own formatter so both sides agree.
export const todayIso = (now: Date = new Date()): string =>
  now.toISOString().slice(0, 10)

export const nextMonthStartLabel = (now: Date): string => {
  const next = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  )
  return formatScheduleDate(next.toISOString().slice(0, 10))
}

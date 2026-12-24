import { formatShortDate } from "./date"

const FREQUENCY_LABELS: Readonly<Record<string, string>> = {
  biweekly: "every two weeks",
  monthly: "monthly",
  weekly: "weekly",
  yearly: "yearly",
}

export const frequencyLabel = (frequency: string): string =>
  FREQUENCY_LABELS[frequency] ??
  (frequency.length > 0
    ? `${frequency.charAt(0).toUpperCase()}${frequency.slice(1)}`
    : "once")

export const formatScheduleDate = (value: string): string =>
  formatShortDate(value.slice(0, 10))

export const scheduleCadence = (frequency: string, nextDate: string): string =>
  `${frequencyLabel(frequency)} · next on ${formatScheduleDate(nextDate)}`

export const scheduleTitle = (description: string): string =>
  description.trim() || "Untitled expense"

export const stopScheduleMessage = (
  description: string,
  amount: string,
  nextDate: string | null
): string => {
  const next = nextDate ? ` Next on ${formatScheduleDate(nextDate)}.` : ""
  return `"${scheduleTitle(description)}" · ${amount}.${next} Existing expenses stay in your history.`
}

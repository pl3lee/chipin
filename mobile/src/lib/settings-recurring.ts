import { parseISODate } from "./date"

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

export const formatScheduleDate = (value: string): string => {
  const date = parseISODate(value.slice(0, 10))
  if (!date) {
    return value
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

export const scheduleCadence = (frequency: string, nextDate: string): string =>
  `${frequencyLabel(frequency)} · next on ${formatScheduleDate(nextDate)}`

export const scheduleTitle = (description: string): string =>
  description.trim() || "Untitled expense"

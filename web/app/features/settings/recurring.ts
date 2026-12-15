const FREQUENCY_LABELS: Readonly<Record<string, string>> = {
  biweekly: "Every two weeks",
  monthly: "Monthly",
  weekly: "Weekly",
  yearly: "Yearly",
}

export const frequencyLabel = (frequency: string) =>
  FREQUENCY_LABELS[frequency] ??
  (frequency.length > 0
    ? `${frequency[0].toUpperCase()}${frequency.slice(1)}`
    : "Once")

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export const formatScheduleDate = (value: string) => {
  const match = DATE_PATTERN.exec(value)
  if (!match) {
    return value
  }

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  )
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

export const scheduleCadence = (frequency: string, nextDate: string) =>
  `${frequencyLabel(frequency)} · next on ${formatScheduleDate(nextDate)}`

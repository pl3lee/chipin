/** Local calendar day of an RFC 3339 instant; a date-only value passes through, null when unparseable. */
export const localDateISO = (timestamp: string): string | null => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) {
    return timestamp
  }
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) {
    return null
  }
  return todayISO(date)
}

export const todayISO = (now: Date = new Date()): string => {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, "0")
  const day = String(now.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

const SHORT_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/

const shortDayFormatter = (withYear: boolean) =>
  new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    ...(withYear ? { year: "numeric" as const } : {}),
  })

/** "Jan 15" in the current year, "Jan 15, 2026" outside it; the value itself when unparseable. */
export const shortDateLabel = (
  value: string,
  now: Date = new Date()
): string => {
  const match = SHORT_DATE_PATTERN.exec(value)
  if (!match) {
    return value
  }
  const year = Number(match[1])
  const date = new Date(Date.UTC(year, Number(match[2]) - 1, Number(match[3])))
  return shortDayFormatter(year !== now.getFullYear()).format(date)
}

const longDayFormatter = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
})

/** "January 15, 2026" for a date-only value; the value itself when unparseable. */
export const longDateLabel = (value: string): string => {
  const match = SHORT_DATE_PATTERN.exec(value)
  if (!match) {
    return value
  }
  const date = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  )
  return longDayFormatter.format(date)
}

export const ratesDateLabel = (value: string): string => longDateLabel(value)

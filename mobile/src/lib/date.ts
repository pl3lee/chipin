const pad = (value: number) => String(value).padStart(2, "0")

const DATE_LOCALE = "en-US"

const shortDateFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: "numeric",
  month: "short",
})

const timeFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  hour: "numeric",
  minute: "2-digit",
})

export const todayISO = (now: Date = new Date()): string =>
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`

export const dateToISO = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const parseISODate = (value: string): Date | null => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    return null
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const date = new Date(year, month - 1, day)
  return Number.isNaN(date.getTime()) ? null : date
}

const toDate = (value: string): Date | null => {
  const iso = parseISODate(value)
  if (iso) {
    return iso
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export const formatShortDate = (value: string): string => {
  const date = toDate(value)
  if (!date) {
    return value
  }

  return shortDateFormatter.format(date)
}

export const formatLongDate = (date: Date): string =>
  new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date)

export const formatDayLabel = (
  value: string,
  now: Date = new Date()
): string => {
  const date = toDate(value)
  if (!date) {
    return value
  }

  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const difference = Math.round((today.getTime() - day.getTime()) / 86_400_000)

  if (difference === 0) {
    return "Today"
  }
  if (difference === 1) {
    return "Yesterday"
  }

  // One compact shape for every row, pill and section header: "Dec 3", with the
  // year only when it is not the current one. Weekdays stay out of it so a date
  // reads the same wherever it appears.
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    ...(day.getFullYear() === today.getFullYear()
      ? {}
      : { year: "numeric" as const }),
  }).format(day)
}

export const formatTime = (value: string): string => {
  const date = toDate(value)
  if (!date) {
    return ""
  }

  return timeFormatter.format(date)
}

export const dayKey = (value: string): string => {
  const date = toDate(value)
  if (!date) {
    return value
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

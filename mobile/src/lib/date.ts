const pad = (value: number) => String(value).padStart(2, "0")

const DATE_LOCALE = "en-US"

// A cached Intl formatter keeps the zone it was built in, while Date getters
// follow the live one, so a device zone change needs a new formatter.
// https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat/DateTimeFormat#timezone
const byCurrentOffset = <T>(build: () => T): (() => T) => {
  let cached: { formatter: T; offset: number } | null = null

  return () => {
    const offset = new Date().getTimezoneOffset()
    if (cached?.offset !== offset) {
      cached = { formatter: build(), offset }
    }
    return cached.formatter
  }
}

const utcShortDateFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})

const utcShortDateWithYearFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
  year: "numeric",
})

const utcLongDateFormatter = new Intl.DateTimeFormat(DATE_LOCALE, {
  day: "numeric",
  month: "long",
  timeZone: "UTC",
  year: "numeric",
})

const localShortDateFormatter = byCurrentOffset(
  () =>
    new Intl.DateTimeFormat(DATE_LOCALE, {
      day: "numeric",
      month: "short",
    })
)

const localShortDateWithYearFormatter = byCurrentOffset(
  () =>
    new Intl.DateTimeFormat(DATE_LOCALE, {
      day: "numeric",
      month: "short",
      year: "numeric",
    })
)

const localTimeFormatter = byCurrentOffset(
  () =>
    new Intl.DateTimeFormat(DATE_LOCALE, {
      hour: "numeric",
      minute: "2-digit",
    })
)

const localShortDateTimeFormatter = byCurrentOffset(
  () =>
    new Intl.DateTimeFormat(DATE_LOCALE, {
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      month: "short",
    })
)

const localLongDateFormatter = byCurrentOffset(
  () =>
    new Intl.DateTimeFormat(DATE_LOCALE, {
      day: "numeric",
      month: "long",
      year: "numeric",
    })
)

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

const utcCalendarDay = (date: Date): Date =>
  new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()))

export const formatShortDate = (
  value: string,
  now: Date = new Date()
): string => {
  const iso = parseISODate(value)
  if (iso) {
    const day = utcCalendarDay(iso)
    return iso.getFullYear() === now.getFullYear()
      ? utcShortDateFormatter.format(day)
      : utcShortDateWithYearFormatter.format(day)
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return date.getFullYear() === now.getFullYear()
    ? localShortDateFormatter().format(date)
    : localShortDateWithYearFormatter().format(date)
}

export const formatLongDate = (date: Date): string =>
  localLongDateFormatter().format(date)

export const formatLongISODate = (value: string): string | null => {
  const date = parseISODate(value)
  if (!date) {
    return null
  }

  return utcLongDateFormatter.format(utcCalendarDay(date))
}

export const formatShortDateTime = (value: string): string | null => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? null
    : localShortDateTimeFormatter().format(date)
}

export const formatDayLabel = (
  value: string,
  now: Date = new Date()
): string => {
  const date = toDate(value)
  if (!date) {
    return value
  }

  const year = date.getFullYear()
  const month = date.getMonth()
  const day = date.getDate()

  const midnight = new Date(year, month, day)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const difference = Math.round(
    (today.getTime() - midnight.getTime()) / 86_400_000
  )

  if (difference === 0) {
    return "Today"
  }
  if (difference === 1) {
    return "Yesterday"
  }

  const formatter =
    year === now.getFullYear()
      ? utcShortDateFormatter
      : utcShortDateWithYearFormatter

  return formatter.format(new Date(Date.UTC(year, month, day)))
}

export const formatTime = (value: string): string => {
  const date = toDate(value)
  if (!date) {
    return ""
  }

  return localTimeFormatter().format(date)
}

export const dayKey = (value: string): string => {
  const date = toDate(value)
  if (!date) {
    return value
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

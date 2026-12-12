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

export const localDateISO = (timestamp: string): string | null => {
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

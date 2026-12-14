export const CREATE_PLACEHOLDER = "__create_placeholder__"

export const csvFileName = (
  disposition: string | null,
  fallback: string
): string => {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition ?? "")
  const name = (match?.[1] ?? "").trim().replace(/[\\/]/g, "-")
  const cleaned = name.replace(/^\.+/, "").trim()
  if (cleaned === "") {
    return fallback
  }

  return cleaned.toLowerCase().endsWith(".csv") ? cleaned : `${cleaned}.csv`
}

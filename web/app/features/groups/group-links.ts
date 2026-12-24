export const groupExportCsvUrl = (groupId: string): string =>
  `/v1/export/expenses.csv?group_id=${encodeURIComponent(groupId)}`

export const groupImportUrl = (groupId: string): string =>
  `/app/settings?tab=import&group=${encodeURIComponent(groupId)}`

export const copyToClipboard = async (value: string): Promise<void> => {
  await navigator.clipboard.writeText(value)
}

export const shareGroupInvite = async (name: string, url: string) => {
  const data = { title: `Join ${name} on ChipIn`, url }
  if (navigator.share && (navigator.canShare?.(data) ?? true)) {
    try {
      await navigator.share(data)
      return "shared"
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return "cancelled"
      }
      throw error
    }
  }

  await copyToClipboard(url)
  return "copied"
}

const FIELD_LABELS: ReadonlyMap<string, string> = new Map([
  ["agent_name", "agent name"],
  ["comment", "comment"],
  ["display_name", "display name"],
  ["expense_description", "expense description"],
  ["expense_notes", "expense notes"],
  ["group_name", "group name"],
  ["import_filename", "import filename"],
  ["item_name", "item names"],
  ["payment_notes", "payment notes"],
])

export const moderationMessage = (
  headers: Pick<Headers, "get">
): string | null => {
  const fields = headers.get("Chipin-Masked-Fields")
  if (!fields) {
    return null
  }
  const labels = fields
    .split(",")
    .flatMap((field) => FIELD_LABELS.get(field.trim()) ?? [])
  return labels.length ? `Profanity was masked in: ${labels.join(", ")}.` : null
}

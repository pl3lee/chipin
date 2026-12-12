import type { ImportPreviewBody } from "@chipin/core/generated/model"

export type ImportMappingDraft = {
  column: string
  mode: "person" | "placeholder"
  personId: string
  placeholderName: string
}

export type ImportColumnMapping =
  | { column: string; create_placeholder_name: string }
  | { column: string; person_id: string }

export const CREATE_PLACEHOLDER = "__create_placeholder__"

export const initialImportMapping = (
  preview: ImportPreviewBody
): ImportMappingDraft[] =>
  (preview.suggested_mapping && preview.suggested_mapping.length > 0
    ? preview.suggested_mapping
    : (preview.people_columns ?? []).map((column) => ({
        column,
        person_id: null,
      }))
  ).map((suggestion) =>
    suggestion.person_id
      ? {
          column: suggestion.column,
          mode: "person",
          personId: suggestion.person_id,
          placeholderName: suggestion.column,
        }
      : {
          column: suggestion.column,
          mode: "placeholder",
          personId: "",
          placeholderName: suggestion.column,
        }
  )

export const importMappingIssue = (
  drafts: readonly ImportMappingDraft[]
): string | null => {
  for (const draft of drafts) {
    if (draft.mode === "person" && draft.personId.trim().length === 0) {
      return `Choose who "${draft.column}" is.`
    }
    if (
      draft.mode === "placeholder" &&
      draft.placeholderName.trim().length === 0
    ) {
      return `Name the placeholder for "${draft.column}".`
    }
  }

  return null
}

export const importMappingBody = (
  drafts: readonly ImportMappingDraft[]
): ImportColumnMapping[] =>
  drafts.map((draft) =>
    draft.mode === "person"
      ? { column: draft.column, person_id: draft.personId }
      : {
          column: draft.column,
          create_placeholder_name: draft.placeholderName.trim(),
        }
  )

export const importPreviewSummary = (preview: ImportPreviewBody): string => {
  const rowCount = preview.row_count
  const rows = `${rowCount} ${rowCount === 1 ? "row" : "rows"}`
  const payments =
    preview.payment_count > 0
      ? ` · ${preview.payment_count} ${preview.payment_count === 1 ? "payment" : "payments"}`
      : ""
  const currencies = preview.currencies ?? []
  const codes = currencies.length > 0 ? ` · ${currencies.join(", ")}` : ""

  return `${rows}${payments}${codes}`
}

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

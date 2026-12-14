export type ImportPreview = {
  currencies: string[]
  payment_count: number
  people_columns: string[]
  row_count: number
  suggested_mapping: { column: string; person_id: string | null }[]
  sample_rows: {
    date: string
    description: string
    category: string
    cost: string
    currency: string
    is_payment: boolean
    paid_by: string
  }[]
}

export type ColumnMapping =
  | { column: string; person_id: string }
  | { column: string; create_placeholder_name: string }

export type MappingDraft = {
  column: string
  mode: "person" | "placeholder"
  personId: string
  placeholderName: string
}

export const PLACEHOLDER_VALUE = "__create_placeholder__"

export const initialMapping = (preview: ImportPreview): MappingDraft[] =>
  (preview.suggested_mapping.length > 0
    ? preview.suggested_mapping
    : preview.people_columns.map((column) => ({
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

export const mappingIssue = (drafts: readonly MappingDraft[]) => {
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

export const mappingBody = (drafts: readonly MappingDraft[]): ColumnMapping[] =>
  drafts.map((draft) =>
    draft.mode === "person"
      ? { column: draft.column, person_id: draft.personId }
      : {
          column: draft.column,
          create_placeholder_name: draft.placeholderName.trim(),
        }
  )

export const previewSummary = (preview: ImportPreview) => {
  const rows = preview.row_count + (preview.row_count === 1 ? " row" : " rows")
  const payments =
    preview.payment_count > 0
      ? ` · ${preview.payment_count} ${preview.payment_count === 1 ? "payment" : "payments"}`
      : ""
  const currencies =
    preview.currencies.length > 0 ? ` · ${preview.currencies.join(", ")}` : ""

  return `${rows}${payments}${currencies}`
}

export const exportUrl = (groupId?: string) =>
  groupId
    ? `/v1/export/expenses.csv?group_id=${encodeURIComponent(groupId)}`
    : "/v1/export/expenses.csv"

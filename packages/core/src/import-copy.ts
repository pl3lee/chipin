import { shortDateLabel } from "./date"
import { formatMoney, toMinor } from "./money"

const counted = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

const countLabel = (rowCount: number, paymentCount: number): string => {
  const expenses = counted(rowCount - paymentCount, "expense", "expenses")
  const payments =
    paymentCount > 0
      ? ` and ${counted(paymentCount, "payment", "payments")}`
      : ""

  return `${expenses}${payments}`
}

export const importButtonLabel = (
  rowCount: number,
  paymentCount: number
): string => `Import ${countLabel(rowCount, paymentCount)}`

export const importedLabel = (rowCount: number, paymentCount: number): string =>
  `Imported ${countLabel(rowCount, paymentCount)}`

export const importChooseGroupHint = "Choose a group before picking a CSV file."

export type ImportErrorParts = {
  headline: string
  recovery: string
}

export const importErrorParts = (
  data: unknown,
  fallbackHeadline: string
): ImportErrorParts => {
  if (typeof data !== "object" || data === null) {
    return { headline: fallbackHeadline, recovery: "" }
  }
  const record = data as { detail?: unknown; recovery?: unknown }
  const headline =
    typeof record.detail === "string" && record.detail !== ""
      ? record.detail
      : fallbackHeadline
  const recovery = typeof record.recovery === "string" ? record.recovery : ""

  return { headline, recovery }
}

export type ImportApiError = {
  correction: "file" | "mapping" | "file-or-mapping" | null
  display: ImportErrorParts
}

export const importApiError = (
  status: number | undefined,
  data: unknown,
  fallbackHeadline: string,
  stage: "preview" | "import" = "import"
): ImportApiError => {
  const display = importErrorParts(data, fallbackHeadline)
  if (status !== 422) {
    return { correction: null, display }
  }

  const recovery =
    typeof data === "object" && data !== null && "recovery" in data
      ? data.recovery
      : null
  switch (recovery) {
    case "Fix the file and choose it again. Nothing was imported.":
      return { correction: "file", display }
    case "Review the mapping and try again. Nothing was imported.":
      return { correction: "mapping", display }
    default:
      return {
        correction: "file-or-mapping",
        display: {
          ...display,
          recovery:
            display.recovery.trim() !== ""
              ? display.recovery
              : stage === "preview"
                ? "Choose a corrected CSV."
                : "Choose a corrected CSV or change the people mapping.",
        },
      }
  }
}

export type ImportMappingPerson = {
  column: string
  mode: "person" | "placeholder"
  personId: string
  placeholderName: string
}

const mappedPersonName = (
  draft: ImportMappingPerson,
  memberName: (personId: string) => string | null,
  meId: string
): string | null => {
  if (meId !== "" && draft.personId === meId) {
    return "you"
  }

  return memberName(draft.personId)
}

export const importMappingTarget = (
  draft: ImportMappingPerson,
  memberName: (personId: string) => string | null,
  meId: string
): string => {
  if (draft.mode === "placeholder") {
    return "new placeholder"
  }

  return mappedPersonName(draft, memberName, meId) ?? "Choose a member"
}

export const importPayerLabel = (
  columns: readonly string[],
  drafts: readonly ImportMappingPerson[],
  memberName: (personId: string) => string | null,
  meId: string
): string =>
  columns
    .map((column) => {
      const draft = drafts.find((candidate) => candidate.column === column)
      if (!draft) {
        return column
      }
      if (draft.mode === "placeholder") {
        return draft.placeholderName.trim() || column
      }
      return mappedPersonName(draft, memberName, meId) ?? column
    })
    .join(", ")

export type ImportPreviewMappingLike = {
  people_columns?: string[] | null
  suggested_mapping?:
    | readonly {
        column: string
        person_id?: string | null
      }[]
    | null
}

export const initialImportMapping = (
  preview: ImportPreviewMappingLike
): ImportMappingPerson[] =>
  ((preview.suggested_mapping ?? []).length > 0
    ? (preview.suggested_mapping ?? [])
    : (preview.people_columns ?? []).map((column) => ({
        column,
        person_id: null,
      }))
  ).map((suggestion) =>
    suggestion.person_id
      ? {
          column: suggestion.column,
          mode: "person" as const,
          personId: suggestion.person_id,
          placeholderName: suggestion.column,
        }
      : {
          column: suggestion.column,
          mode: "placeholder" as const,
          personId: "",
          placeholderName: suggestion.column,
        }
  )

export const importMappingSummary = (
  drafts: readonly ImportMappingPerson[]
): string => {
  const matches = drafts.filter(
    (draft) => draft.mode === "person" && draft.personId.trim() !== ""
  ).length
  const placeholders = drafts.filter(
    (draft) =>
      draft.mode === "placeholder" && draft.placeholderName.trim() !== ""
  ).length
  return `${counted(matches, "existing match", "existing matches")} · ${counted(placeholders, "new placeholder", "new placeholders")}`
}

export const importMappingIssue = (
  drafts: readonly ImportMappingPerson[]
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

export type ImportColumnMapping =
  | { column: string; create_placeholder_name: string }
  | { column: string; person_id: string }

export const importMappingBody = (
  drafts: readonly ImportMappingPerson[]
): ImportColumnMapping[] =>
  drafts.map((draft) =>
    draft.mode === "person"
      ? { column: draft.column, person_id: draft.personId }
      : {
          column: draft.column,
          create_placeholder_name: draft.placeholderName.trim(),
        }
  )

export type ImportPreviewRowLike = {
  cost: string
  currency: string
  date: string
  description: string
  paid_by_columns?: string[] | null
}

export type ImportPreviewRowView = {
  amount: string
  date: string
  description: string
  paidBy: string
}

const previewAmount = (row: ImportPreviewRowLike): string => {
  const cost = row.cost.trim().replace(/^\+/, "")
  try {
    return formatMoney(toMinor(cost, row.currency), row.currency)
  } catch {
    return `${row.cost} ${row.currency}`
  }
}

export const importPreviewRows = (
  preview: {
    row_count: number
    sample_rows?: readonly ImportPreviewRowLike[] | null
  },
  payerLabel: (columns: readonly string[]) => string,
  now: Date = new Date()
): { more: string | null; rows: ImportPreviewRowView[] } => {
  const shown = preview.sample_rows ?? []
  const rows = shown.map((row) => ({
    amount: previewAmount(row),
    date: shortDateLabel(row.date, now),
    description: row.description,
    paidBy: payerLabel(row.paid_by_columns ?? []),
  }))

  return {
    more:
      preview.row_count > shown.length
        ? `+ ${preview.row_count - shown.length} more`
        : null,
    rows,
  }
}

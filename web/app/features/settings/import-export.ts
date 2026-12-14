import type { ImportPreviewBody } from "@chipin/core/generated/model"

export type ImportPreview = ImportPreviewBody

export const PLACEHOLDER_VALUE = "__create_placeholder__"

export const exportUrl = (groupId?: string) =>
  groupId
    ? `/v1/export/expenses.csv?group_id=${encodeURIComponent(groupId)}`
    : "/v1/export/expenses.csv"

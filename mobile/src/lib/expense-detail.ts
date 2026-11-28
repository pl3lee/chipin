import type { ActivityBody, Expense } from "@/generated/api/model"

import { parseISODate } from "./date"
import { displayName, midSentenceName } from "./person"
import { pluralize } from "./plural"

const SPLIT_METHOD_LABELS: Readonly<Record<string, string>> = {
  adjustment: "by adjustment",
  equal: "equally",
  exact: "by exact amounts",
  itemized: "by item",
  percent: "by percent",
  shares: "by shares",
}

export const splitMethodLabel = (method: string): string =>
  SPLIT_METHOD_LABELS[method] ?? method

const REPEAT_LABELS: Readonly<Record<string, string>> = {
  biweekly: "every two weeks",
  monthly: "monthly",
  weekly: "weekly",
  yearly: "yearly",
}

export const repeatLabel = (repeat: string): string =>
  REPEAT_LABELS[repeat] ?? repeat

const isoDay = (value: string): string => value.slice(0, 10)

export const formatDetailDate = (value: string): string => {
  const date = parseISODate(isoDay(value))
  if (!date) {
    return value
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

export const formatDetailTime = (value: string): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
  }).format(date)
}

export const expenseSubtitle = (expense: Expense): string =>
  `${formatDetailDate(expense.date)} · ${expense.group_name || "Direct"}`

export const expenseHistorySentence = (
  activity: ActivityBody,
  meId: string
): string => {
  const actor = displayName(activity.actor, meId, "Someone")
  const description = activity.payload.expense_description ?? "this expense"

  switch (activity.kind) {
    case "expense_created":
      return `${actor} added ${description}`
    case "expense_updated": {
      const fields = activity.payload.changed_fields ?? []
      return fields.length > 0
        ? `${actor} changed ${fields.join(", ")}`
        : `${actor} edited ${description}`
    }
    case "expense_deleted":
      return `${actor} deleted ${description}`
    case "expense_restored":
      return `${actor} restored ${description}`
    case "comment_added":
      return `${actor} commented`
    case "payment_recorded":
      return `${actor} recorded a payment`
    case "payment_updated":
      return `${actor} edited a payment`
    default:
      return `${actor} updated this entry`
  }
}

export const createdViaAgent = (activities: readonly ActivityBody[]): boolean =>
  activities.some(
    (activity) => activity.kind === "expense_created" && activity.via_agent
  )

export const addedByLine = (
  expense: Expense,
  meId: string,
  viaAgent: boolean
): string => {
  const parts = [
    `Added by ${midSentenceName(expense.created_by, meId)} on ${formatDetailDate(
      expense.created_at
    )}`,
  ]

  if (viaAgent) {
    parts.push("via agent")
  }

  if (expense.deleted_at === null) {
    if (expense.updated_by.id !== expense.created_by.id) {
      parts.push(`edited by ${midSentenceName(expense.updated_by, meId)}`)
    } else if (expense.updated_at !== expense.created_at) {
      parts.push("edited")
    }
  }

  return parts.join(" · ")
}

const RECEIPT_EXTENSIONS: Readonly<Record<string, string>> = {
  "application/pdf": "pdf",
  "image/heic": "heic",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
}

export const receiptExtension = (contentType: string): string => {
  const mediaType = (contentType.split(";")[0] ?? "").trim().toLowerCase()
  return RECEIPT_EXTENSIONS[mediaType] ?? "bin"
}

export const shareValueLabel = (
  method: string,
  value: string
): string | null => {
  if (value === "") {
    return null
  }
  if (method === "percent") {
    return `${value}%`
  }
  if (method === "shares") {
    const shares = Number(value)
    return Number.isFinite(shares) ? pluralize(shares, "share") : null
  }

  return null
}

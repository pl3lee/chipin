import type { ActivityBody, Expense, Item, Person } from "@/generated/api/model"

import { formatLongISODate, formatShortDateTime } from "./date"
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

export const formatDetailDate = (value: string): string =>
  formatLongISODate(value.slice(0, 10)) ?? value

export const formatDetailTime = (value: string): string =>
  formatShortDateTime(value) ?? value

export const expenseSubtitle = (expense: Expense): string =>
  `${formatDetailDate(expense.date)} · ${expense.group_name || "Direct"}`

const itemPeople = (item: Item): readonly string[] => item.person_ids ?? []

export const unclaimedItemCount = (expense: Expense): number =>
  (expense.items ?? []).filter((item) => itemPeople(item).length === 0).length

/** The lines are a checklist only where a claim can be made: an itemized group expense. */
export const showsClaimLines = (expense: Expense): boolean =>
  expense.kind === "expense" &&
  expense.deleted_at === null &&
  expense.group_id !== null &&
  expense.split_method === "itemized" &&
  (expense.items ?? []).length > 0

/** The accent pill an expense row carries while lines of it are still unclaimed. */
export const claimPillLabel = (expense: Expense): string | null => {
  if (!showsClaimLines(expense)) {
    return null
  }
  const unclaimed = unclaimedItemCount(expense)

  return unclaimed === 0 ? null : `${unclaimed} to claim`
}

export const unclaimedLinesNotice = (
  expense: Expense,
  meId: string
): string | null => {
  const lines = expense.items ?? []
  const unclaimed = unclaimedItemCount(expense)
  if (lines.length === 0) {
    return null
  }
  if (unclaimed === 0) {
    return `All ${pluralize(lines.length, "line")} claimed`
  }
  const payers = expense.payers ?? []
  const bearer =
    payers.length === 1
      ? midSentenceName(payers[0]?.person, meId)
      : "the payers"

  return `${unclaimed} of ${pluralize(lines.length, "line")} unclaimed · they count toward ${bearer} until claimed`
}

export type ClaimablePerson = {
  id: string
  isPlaceholder: boolean
  name: string
}

/** Everyone the expense names, which is who its lines can show on an avatar. */
export const claimablePeople = (expense: Expense): ClaimablePerson[] => {
  const people = new Map<string, ClaimablePerson>()
  const add = (person: Person) =>
    people.set(person.id, {
      id: person.id,
      isPlaceholder: person.is_placeholder,
      name: person.name,
    })
  for (const share of expense.shares ?? []) {
    add(share.person)
  }
  for (const payer of expense.payers ?? []) {
    add(payer.person)
  }
  add(expense.created_by)
  add(expense.updated_by)

  return [...people.values()]
}

export type ShareLine = { amountMinor: number; currency: string }

/** My owed share of the expense, which a claim moves as it moves the lines. */
export const myShareLine = (
  expense: Expense,
  meId: string
): ShareLine | null => {
  const share = (expense.shares ?? []).find(
    (candidate) => candidate.person.id === meId
  )

  return share
    ? { amountMinor: share.owed_minor, currency: expense.currency }
    : null
}

/** The expense a claim is about to land on, drawn before the server answers. */
export const withItemClaim = (
  expense: Expense,
  itemId: string,
  personId: string,
  claimed: boolean
): Expense => {
  const lines = expense.items ?? []
  if (!lines.some((line) => line.id === itemId)) {
    return expense
  }

  return {
    ...expense,
    items: lines.map((line) => {
      if (line.id !== itemId) {
        return line
      }
      const people = itemPeople(line)
      const personIds = claimed
        ? people.includes(personId)
          ? [...people]
          : [...people, personId]
        : people.filter((id) => id !== personId)

      return { ...line, person_ids: personIds }
    }),
  }
}

const claimSentence = (
  activity: ActivityBody,
  meId: string,
  verb: "claimed" | "unclaimed"
): string => {
  const actor = activity.actor
  const subject = activity.payload.subject_person
  const name = activity.payload.item_name?.trim() || "a line"
  const forSomeone =
    subject && subject.id !== actor?.id
      ? ` for ${midSentenceName(subject, meId)}`
      : ""

  return `${displayName(actor, meId, "Someone")} ${verb} ${name}${forSomeone}`
}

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
    case "item_claimed":
      return claimSentence(activity, meId, "claimed")
    case "item_unclaimed":
      return claimSentence(activity, meId, "unclaimed")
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

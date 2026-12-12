import { formatMoney } from "@chipin/core/money"
import type { ActivityBody, ActivityPayloadBody } from "~/generated/api/model"
import { displayName, midSentenceName } from "~/lib/person-name"

export type ActivitySegment = {
  emphasis?: boolean
  text: string
}

export type KeyedActivitySegment = ActivitySegment & {
  id: number
}

export type ActivityDay = {
  activities: ActivityBody[]
  key: string
  label: string
}

export type ActivityEffect = {
  amountMinor: number
  currency: string
  label: "you borrowed" | "you lent" | "you paid" | "you received"
}

const CONVERSION_KINDS: ReadonlySet<string> = new Set([
  "conversion_deleted",
  "conversion_restored",
  "currency_converted",
])

export type ActivityContext = "expenseHistory" | "feed"

const plain = (text: string): ActivitySegment => ({ text })
const strong = (text: string): ActivitySegment => ({ emphasis: true, text })

const actorName = (activity: ActivityBody, meId: string) =>
  displayName(activity.actor, meId, "Someone")

const isMe = (activity: ActivityBody, meId: string) =>
  activity.actor?.id === meId

const subjectName = (activity: ActivityBody, meId: string) =>
  midSentenceName(activity.payload.subject_person, meId)

const expenseName = (activity: ActivityBody) =>
  activity.payload.expense_description?.trim() || "an expense"

const excerpt = (value: string, limit = 90) => {
  const trimmed = value.trim()
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1)}…` : trimmed
}

const groupName = (activity: ActivityBody) => activity.group_name

const withGroup = (segments: ActivitySegment[], activity: ActivityBody) => {
  const group = groupName(activity)
  return group ? [...segments, plain(" in "), strong(group)] : segments
}

const actorSegments = (activity: ActivityBody, meId: string) =>
  isMe(activity, meId) ? plain("You") : strong(actorName(activity, meId))

const conversionScope = (activity: ActivityBody): ActivitySegment[] => {
  const group = groupName(activity)
  const target = activity.payload.currency

  return [
    ...(group ? [strong(group), plain(" balances")] : [plain("balances")]),
    ...(target ? [plain(" to "), strong(target)] : []),
  ]
}

const paymentAmount = (payload: ActivityPayloadBody) => {
  if (payload.total_minor === undefined || !payload.currency) {
    return null
  }
  return formatMoney(payload.total_minor, payload.currency)
}

const claimLine = (activity: ActivityBody) =>
  activity.payload.item_name?.trim() || "a line"

const claimTarget = (
  activity: ActivityBody,
  meId: string
): ActivitySegment[] => {
  const subject = activity.payload.subject_person
  if (!subject || subject.id === activity.actor?.id) {
    return []
  }
  return [plain(" for "), strong(midSentenceName(subject, meId, "someone"))]
}

const claimSegments = (
  activity: ActivityBody,
  meId: string,
  context: ActivityContext,
  verb: "claimed" | "unclaimed"
): ActivitySegment[] => {
  const segments = [
    actorSegments(activity, meId),
    plain(` ${verb} `),
    strong(claimLine(activity)),
    ...claimTarget(activity, meId),
  ]
  return context === "feed"
    ? [...segments, plain(" on "), strong(expenseName(activity))]
    : segments
}

const activitySegments = (
  activity: ActivityBody,
  meId: string,
  context: ActivityContext
): ActivitySegment[] => {
  const actor = actorSegments(activity, meId)

  switch (activity.kind) {
    case "expense_created":
      return withGroup(
        [actor, plain(" added "), strong(expenseName(activity))],
        activity
      )
    case "expense_updated": {
      const changed = activity.payload.changed_fields
      const sentence = withGroup(
        [actor, plain(" updated "), strong(expenseName(activity))],
        activity
      )
      return changed && changed.length > 0
        ? [...sentence, plain(` (${changed.join(", ")})`)]
        : sentence
    }
    case "expense_deleted":
      return withGroup(
        [actor, plain(" deleted "), strong(expenseName(activity))],
        activity
      )
    case "expense_restored":
      return withGroup(
        [actor, plain(" restored "), strong(expenseName(activity))],
        activity
      )
    case "comment_added": {
      const body = activity.payload.comment_body
        ? `: “${excerpt(activity.payload.comment_body)}”`
        : ""
      return withGroup(
        [
          actor,
          plain(" commented on "),
          strong(expenseName(activity)),
          plain(body),
        ],
        activity
      )
    }
    case "payment_recorded": {
      const amount = paymentAmount(activity.payload)
      return withGroup(
        [
          actor,
          plain(" recorded "),
          ...(amount
            ? [strong(amount), plain(" payment")]
            : [plain("a payment")]),
        ],
        activity
      )
    }
    case "payment_updated": {
      const amount = paymentAmount(activity.payload)
      return withGroup(
        [
          actor,
          plain(" updated "),
          ...(amount
            ? [strong(amount), plain(" payment")]
            : [plain("a payment")]),
        ],
        activity
      )
    }
    case "group_created":
      return [
        actor,
        plain(" created "),
        strong(groupName(activity) || "a group"),
      ]
    case "group_updated":
      return [
        actor,
        plain(" updated "),
        strong(groupName(activity) || "a group"),
      ]
    case "member_added":
      return [
        actor,
        plain(" added "),
        strong(subjectName(activity, meId)),
        plain(" to "),
        strong(groupName(activity) || "the group"),
      ]
    case "member_removed":
      return [
        actor,
        plain(" removed "),
        strong(subjectName(activity, meId)),
        plain(" from "),
        strong(groupName(activity) || "the group"),
      ]
    case "member_joined":
      return [
        isMe(activity, meId)
          ? plain("You")
          : strong(subjectName(activity, meId)),
        plain(" joined "),
        strong(groupName(activity) || "the group"),
      ]
    case "placeholder_claimed":
      return withGroup(
        [
          isMe(activity, meId)
            ? plain("You")
            : strong(subjectName(activity, meId)),
          plain(
            isMe(activity, meId)
              ? " claimed your place"
              : " claimed their place"
          ),
        ],
        activity
      )
    case "currency_converted":
      return [actor, plain(" converted "), ...conversionScope(activity)]
    case "conversion_deleted":
      return [
        actor,
        plain(" undid the conversion of "),
        ...conversionScope(activity),
      ]
    case "conversion_restored":
      return [
        actor,
        plain(" restored the conversion of "),
        ...conversionScope(activity),
      ]
    case "item_claimed":
      return claimSegments(activity, meId, context, "claimed")
    case "item_unclaimed":
      return claimSegments(activity, meId, context, "unclaimed")
    case "reminder_sent":
      return [
        actor,
        plain(" reminded "),
        strong(subjectName(activity, meId)),
        ...(groupName(activity)
          ? [plain(" about "), strong(groupName(activity))]
          : []),
      ]
    default:
      return [actor, plain(" updated the ledger")]
  }
}

export const describeActivity = (
  activity: ActivityBody,
  meId: string,
  context: ActivityContext = "feed"
): KeyedActivitySegment[] =>
  activitySegments(activity, meId, context).map((segment, index) => ({
    ...segment,
    id: index,
  }))

export const activityEffect = (
  activity: ActivityBody,
  defaultCurrency: string
): ActivityEffect | null => {
  if (activity.my_effect_minor === 0) {
    return null
  }

  // A conversion moves balances instead of spending, so it has no effect to
  // report.
  if (
    activity.kind === "expense_deleted" ||
    activity.kind === "item_claimed" ||
    activity.kind === "item_unclaimed" ||
    CONVERSION_KINDS.has(activity.kind)
  ) {
    return null
  }

  const currency = activity.payload.currency ?? defaultCurrency
  const isPayment = activity.kind.startsWith("payment")
  const positive = activity.my_effect_minor > 0

  return {
    amountMinor: Math.abs(activity.my_effect_minor),
    currency,
    label: isPayment
      ? positive
        ? "you paid"
        : "you received"
      : positive
        ? "you lent"
        : "you borrowed",
  }
}

const toDate = (value: string) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

const startOfDay = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate())

export const activityDayKey = (value: string) => {
  const date = toDate(value)
  if (!date) {
    return value
  }

  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-")
}

export const activityDayLabel = (value: string, now: Date) => {
  const date = toDate(value)
  if (!date) {
    return value
  }

  const day = startOfDay(date)
  const today = startOfDay(now)
  const difference = Math.round((today.getTime() - day.getTime()) / 86_400_000)

  if (difference === 0) {
    return "Today"
  }
  if (difference === 1) {
    return "Yesterday"
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    weekday: "short",
    ...(day.getFullYear() === today.getFullYear()
      ? {}
      : { year: "numeric" as const }),
  }).format(day)
}

export const groupActivitiesByDay = (
  activities: readonly ActivityBody[],
  now: Date
): ActivityDay[] => {
  const days: ActivityDay[] = []
  const byKey = new Map<string, ActivityDay>()

  for (const activity of activities) {
    const key = activityDayKey(activity.created_at)
    let day = byKey.get(key)
    if (!day) {
      day = {
        activities: [],
        key,
        label: activityDayLabel(activity.created_at, now),
      }
      byKey.set(key, day)
      days.push(day)
    }
    day.activities.push(activity)
  }

  return days
}

export const activityTimeLabel = (value: string) => {
  const date = toDate(value)
  if (!date) {
    return ""
  }

  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date)
}

export const unreadActivityIds = (activities: readonly ActivityBody[]) =>
  activities.filter((activity) => !activity.read).map((activity) => activity.id)

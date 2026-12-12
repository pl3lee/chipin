import { formatMoney } from "@chipin/core/money"
import type { ActivityBody } from "@/generated/api/model"
import { dayKey, formatDayLabel } from "./date"
import { displayName, midSentenceName } from "./person"

export type ActivitySegment = {
  emphasis?: boolean
  text: string
}

export type KeyedActivitySegment = ActivitySegment & { id: number }

const plain = (text: string): ActivitySegment => ({ text })
const strong = (text: string): ActivitySegment => ({ emphasis: true, text })

const isMe = (activity: ActivityBody, meId: string) =>
  activity.actor !== null && activity.actor.id === meId

const actorName = (activity: ActivityBody, meId: string) =>
  displayName(activity.actor, meId, "Someone")

const subjectName = (activity: ActivityBody, meId: string) =>
  midSentenceName(activity.payload.subject_person, meId)

const expenseName = (activity: ActivityBody) =>
  activity.payload.expense_description?.trim() || "an expense"

const excerpt = (value: string, limit = 90) => {
  const trimmed = value.trim()
  return trimmed.length > limit ? `${trimmed.slice(0, limit - 1)}…` : trimmed
}

const withGroup = (segments: ActivitySegment[], activity: ActivityBody) =>
  activity.group_name
    ? [...segments, plain(" in "), strong(activity.group_name)]
    : segments

const actorSegments = (activity: ActivityBody, meId: string) =>
  isMe(activity, meId) ? plain("You") : strong(actorName(activity, meId))

const isConversion = (kind: string) =>
  kind === "currency_converted" ||
  kind === "conversion_deleted" ||
  kind === "conversion_restored"

const isItemClaim = (kind: string) =>
  kind === "item_claimed" || kind === "item_unclaimed"

const conversionSegments = (
  actor: ActivitySegment,
  activity: ActivityBody,
  verb: string
): ActivitySegment[] => {
  const currency = activity.payload.currency

  return [
    actor,
    plain(` ${verb} `),
    strong(
      activity.group_name
        ? `${activity.group_name} balances`
        : "the direct balance"
    ),
    ...(currency ? [plain(" to "), strong(currency)] : []),
  ]
}

const paymentAmount = (activity: ActivityBody) => {
  const { total_minor: totalMinor, currency } = activity.payload
  if (totalMinor === undefined || currency === undefined) {
    return null
  }
  return formatMoney(totalMinor, currency)
}

const claimSegments = (
  actor: ActivitySegment,
  activity: ActivityBody,
  meId: string,
  verb: "claimed" | "unclaimed"
): ActivitySegment[] => {
  const subject = activity.payload.subject_person
  const claimedFor =
    subject && subject.id !== activity.actor?.id
      ? [plain(" for "), strong(midSentenceName(subject, meId))]
      : []

  return [
    actor,
    plain(` ${verb} `),
    strong(activity.payload.item_name?.trim() || "a line"),
    ...claimedFor,
    plain(" on "),
    strong(expenseName(activity)),
  ]
}

const segmentsFor = (
  activity: ActivityBody,
  meId: string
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
      return changed !== undefined && changed !== null && changed.length > 0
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
        ? `: "${excerpt(activity.payload.comment_body)}"`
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
      const amount = paymentAmount(activity)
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
    case "currency_converted":
      return conversionSegments(actor, activity, "converted")
    case "conversion_deleted":
      return conversionSegments(actor, activity, "undid the conversion of")
    case "conversion_restored":
      return conversionSegments(actor, activity, "restored the conversion of")
    case "payment_updated": {
      const amount = paymentAmount(activity)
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
        strong(activity.group_name || "a group"),
      ]
    case "group_updated":
      return [
        actor,
        plain(" updated "),
        strong(activity.group_name || "a group"),
      ]
    case "member_added":
      return [
        actor,
        plain(" added "),
        strong(subjectName(activity, meId)),
        plain(" to "),
        strong(activity.group_name || "the group"),
      ]
    case "member_removed":
      return [
        actor,
        plain(" removed "),
        strong(subjectName(activity, meId)),
        plain(" from "),
        strong(activity.group_name || "the group"),
      ]
    case "member_joined":
      return [
        isMe(activity, meId)
          ? plain("You")
          : strong(subjectName(activity, meId)),
        plain(" joined "),
        strong(activity.group_name || "the group"),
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
    case "item_claimed":
      return claimSegments(actor, activity, meId, "claimed")
    case "item_unclaimed":
      return claimSegments(actor, activity, meId, "unclaimed")
    case "reminder_sent":
      return [
        actor,
        plain(" reminded "),
        strong(subjectName(activity, meId)),
        ...(activity.group_name
          ? [plain(" about "), strong(activity.group_name)]
          : []),
      ]
    default:
      return [actor, plain(" updated the ledger")]
  }
}

export const describeActivity = (
  activity: ActivityBody,
  meId: string
): KeyedActivitySegment[] =>
  segmentsFor(activity, meId).map((segment, index) => ({
    ...segment,
    id: index,
  }))

export type ActivityEffect = {
  amountMinor: number
  currency: string
  label: "you borrowed" | "you lent" | "you paid" | "you received"
  tone: "muted" | "owe" | "owed"
}

export const activityEffect = (
  activity: ActivityBody,
  defaultCurrency: string
): ActivityEffect | null => {
  if (
    activity.my_effect_minor === 0 ||
    activity.kind === "expense_deleted" ||
    isConversion(activity.kind) ||
    isItemClaim(activity.kind)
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
    tone: isPayment ? "muted" : positive ? "owed" : "owe",
  }
}

export type ActivityDay = {
  activities: ActivityBody[]
  key: string
  label: string
}

export const groupActivitiesByDay = (
  activities: readonly ActivityBody[],
  now: Date
): ActivityDay[] => {
  const days: ActivityDay[] = []
  const byKey = new Map<string, ActivityDay>()

  for (const activity of activities) {
    const key = dayKey(activity.created_at)
    let day = byKey.get(key)
    if (!day) {
      day = {
        activities: [],
        key,
        label: formatDayLabel(activity.created_at, now),
      }
      byKey.set(key, day)
      days.push(day)
    }
    day.activities.push(activity)
  }

  return days
}

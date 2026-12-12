import type { ActivityBody, ActivityPayloadBody } from "./generated/model"
import { formatMoney } from "./money"
import { displayName, midSentenceName } from "./person"

export type ActivitySegment = {
  emphasis?: boolean
  text: string
}

export type KeyedActivitySegment = ActivitySegment & {
  id: number
}

export type ActivityContext = "expenseHistory" | "feed"

export type ActivityEffect = {
  amountMinor: number
  currency: string
  label: "you borrowed" | "you lent" | "you paid" | "you received"
  tone: "muted" | "owe" | "owed"
}

export type ActivityTarget =
  | { id: string; kind: "conversion" }
  | { id: string; kind: "expense" }
  | { id: string; kind: "friend" }
  | { id: string; kind: "group" }

const CONVERSION_KINDS: ReadonlySet<string> = new Set([
  "conversion_deleted",
  "conversion_restored",
  "currency_converted",
])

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
  return trimmed.length > limit
    ? `${trimmed.slice(0, limit - 1)}\u2026`
    : trimmed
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
    ...(group
      ? [strong(group), plain(" balances")]
      : [strong("the direct balance")]),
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
        ? `: \u201c${excerpt(activity.payload.comment_body)}\u201d`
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

  // A conversion moves balances instead of spending, so it has no effect to report.
  if (
    activity.kind === "expense_deleted" ||
    activity.kind === "item_claimed" ||
    activity.kind === "item_unclaimed" ||
    CONVERSION_KINDS.has(activity.kind)
  ) {
    return null
  }

  const currency = activity.payload.currency || defaultCurrency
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

export const activityTarget = (
  activity: ActivityBody,
  meId: string
): ActivityTarget | null => {
  if (CONVERSION_KINDS.has(activity.kind) && activity.expense_id) {
    return { id: activity.expense_id, kind: "conversion" }
  }
  if (activity.expense_id) {
    return { id: activity.expense_id, kind: "expense" }
  }
  if (activity.group_id) {
    return { id: activity.group_id, kind: "group" }
  }

  const subject = activity.payload.subject_person
  if (subject && subject.id !== meId) {
    return { id: subject.id, kind: "friend" }
  }

  const actor = activity.actor
  if (actor && actor.id !== meId) {
    return { id: actor.id, kind: "friend" }
  }

  return null
}

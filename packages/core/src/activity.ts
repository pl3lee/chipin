import type { ActivityBody } from "./generated/model"
import { formatMoney } from "./money"
import { displayName, midSentenceName } from "./person"

export const ACTIVITY_LABELS = {
  all: "All",
  fromOthers: "From others",
  markAllRead: "Mark all read",
  newSinceVisit: "New since your last visit",
  nothingFromOthers: "Nothing from others yet.",
} as const

export const ACTIVITY_READ_CAP = 200

export type ActivitySegment = {
  emphasis?: boolean
  text: string
}

export type KeyedActivitySegment = ActivitySegment & {
  id: number
}

export type ActivityContext = "expenseHistory" | "feed"

// amountMinor is already signed for display; sign is null when no sign shows.
export type ActivityAmountLabel = {
  amountMinor: number
  currency: string
  sign: "+" | "-" | null
  tone: "muted" | "owe" | "owed"
  word: string | null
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

const withGroup = (
  segments: ActivitySegment[],
  activity: ActivityBody,
  context: ActivityContext
) => {
  if (context === "feed") {
    return segments
  }
  const group = groupName(activity)
  return group ? [...segments, plain(" in "), strong(group)] : segments
}

const paymentAmount = (activity: ActivityBody): string | null => {
  const payload = activity.payload
  if (payload.total_minor === undefined || !payload.currency) {
    return null
  }
  return formatMoney(payload.total_minor, payload.currency)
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
        activity,
        context
      )
    case "expense_updated": {
      const changed = activity.payload.changed_fields
      const sentence = withGroup(
        [actor, plain(" updated "), strong(expenseName(activity))],
        activity,
        context
      )
      return changed && changed.length > 0
        ? [...sentence, plain(` (${changed.join(", ")})`)]
        : sentence
    }
    case "expense_deleted":
      return withGroup(
        [actor, plain(" deleted "), strong(expenseName(activity))],
        activity,
        context
      )
    case "expense_restored":
      return withGroup(
        [actor, plain(" restored "), strong(expenseName(activity))],
        activity,
        context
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
        activity,
        context
      )
    }
    case "payment_recorded":
    case "payment_updated": {
      const verb = activity.kind === "payment_recorded" ? "recorded" : "updated"
      const amount =
        context === "expenseHistory" ? paymentAmount(activity) : null
      return withGroup(
        [
          actor,
          plain(" " + verb + " "),
          ...(amount
            ? [strong(amount), plain(" payment")]
            : [plain("a payment")]),
        ],
        activity,
        context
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
    case "member_removed": {
      const verb = activity.kind === "member_added" ? "added" : "removed"
      const base = [
        actor,
        plain(" " + verb + " "),
        strong(subjectName(activity, meId)),
      ]
      if (context === "feed") {
        return base
      }
      return [
        ...base,
        plain(activity.kind === "member_added" ? " to " : " from "),
        strong(groupName(activity) || "the group"),
      ]
    }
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
        activity,
        context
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

const EXPENSE_AMOUNT_KINDS: ReadonlySet<string> = new Set([
  "expense_created",
  "expense_updated",
  "expense_restored",
])

const PAYMENT_KINDS: ReadonlySet<string> = new Set([
  "payment_recorded",
  "payment_updated",
])

const recordedPair = (
  activity: ActivityBody
): { currency: string; totalMinor: number } | null => {
  const total = activity.payload.total_minor
  const currency = activity.payload.currency
  if (total === undefined || !currency) {
    return null
  }
  return { currency, totalMinor: total }
}

const neutralLabel = (
  pair: { currency: string; totalMinor: number },
  word: string
): ActivityAmountLabel => ({
  amountMinor: pair.totalMinor,
  currency: pair.currency,
  sign: null,
  tone: "muted",
  word,
})

export const activityAmountLabel = (
  activity: ActivityBody,
  defaultCurrency: string
): ActivityAmountLabel | null => {
  if (activity.kind === "expense_deleted") {
    const pair = recordedPair(activity)
    const subject = activity.subject_expense
    return pair
      ? neutralLabel(pair, "removed")
      : subject
        ? neutralLabel(
            { currency: subject.currency, totalMinor: subject.total_minor },
            "removed"
          )
        : null
  }
  if (activity.kind === "item_claimed" || activity.kind === "item_unclaimed") {
    const pair = recordedPair(activity)
    return pair
      ? neutralLabel(
          pair,
          activity.kind === "item_claimed" ? "claimed" : "unclaimed"
        )
      : null
  }

  const isMoneyKind =
    PAYMENT_KINDS.has(activity.kind) || EXPENSE_AMOUNT_KINDS.has(activity.kind)
  if (!isMoneyKind) {
    return null
  }

  const subject = activity.subject_expense
  if (!subject) {
    const pair = recordedPair(activity)
    return pair ? neutralLabel(pair, "total") : null
  }

  const currency =
    subject.currency || activity.payload.currency || defaultCurrency
  const subjectPair = { currency, totalMinor: subject.total_minor }
  const asPayment =
    PAYMENT_KINDS.has(activity.kind) || subject.kind === "payment"

  if (asPayment) {
    // A payment's effect runs the other way to its cash: receiving lowers the
    // balance the activity reports, so the signed amount follows the cash.
    if (activity.my_effect_minor < 0) {
      return {
        amountMinor: -activity.my_effect_minor,
        currency,
        sign: "+",
        tone: "owed",
        word: "received",
      }
    }
    if (activity.my_effect_minor > 0) {
      return {
        amountMinor: -activity.my_effect_minor,
        currency,
        sign: "-",
        tone: "owe",
        word: "paid",
      }
    }
    return neutralLabel(subjectPair, "total")
  }

  if (activity.my_effect_minor === 0) {
    return neutralLabel(subjectPair, "total")
  }
  const positive = activity.my_effect_minor > 0
  return {
    amountMinor: activity.my_effect_minor,
    currency,
    sign: positive ? "+" : "-",
    tone: positive ? "owed" : "owe",
    word: positive ? "lent" : "borrowed",
  }
}

export const activityReadBatches = (
  activities: readonly ActivityBody[]
): string[][] => {
  const ids = activities
    .filter((activity) => !activity.read)
    .map((activity) => activity.id)
  const batches: string[][] = []
  for (let index = 0; index < ids.length; index += ACTIVITY_READ_CAP) {
    batches.push(ids.slice(index, index + ACTIVITY_READ_CAP))
  }
  return batches
}

export const setActivitiesRead = (
  pages: readonly (readonly ActivityBody[])[],
  ids: ReadonlySet<string> | null,
  read: boolean
): { flipped: string[]; pages: ActivityBody[][] } => {
  const flipped: string[] = []
  const seen = new Set<string>()
  const nextPages = pages.map((page) =>
    page.map((activity) => {
      const applies = ids === null || ids.has(activity.id)
      if (!applies || activity.read === read) {
        return activity
      }
      if (!seen.has(activity.id)) {
        seen.add(activity.id)
        flipped.push(activity.id)
      }
      return { ...activity, read }
    })
  )
  return { flipped, pages: nextPages }
}

export const nextUnreadCount = (
  count: number,
  ids: ReadonlySet<string> | null,
  read: boolean,
  flipped: number
): number => {
  if (ids === null && read) {
    return 0
  }
  return Math.max(0, count + (read ? -flipped : flipped))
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

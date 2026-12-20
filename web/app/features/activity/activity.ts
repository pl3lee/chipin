import type { ActivityTarget } from "@chipin/core/activity"
import type { ActivityBody, Person } from "@chipin/core/generated/model"
import { displayName, midSentenceName } from "@chipin/core/person"

export type ActivityDay = {
  activities: ActivityBody[]
  key: string
  label: string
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

export const targetPath = (
  target: ActivityTarget,
  activity?: Pick<ActivityBody, "id" | "kind">
): string => {
  if (target.kind === "group") {
    return `/app/groups/${target.id}`
  }
  if (target.kind === "friend") {
    return `/app/friends/${target.id}`
  }
  const params = new URLSearchParams({ expense: target.id })
  if (activity?.kind === "comment_added" && target.kind === "expense") {
    params.set("section", "comments")
    params.set("activity", activity.id)
  }
  return `?${params}`
}

export const activityPaymentParties = (
  payment: {
    deleted_at: string | null
    id: string
    kind: string
    payers: readonly { person: Person }[] | null
    shares: readonly { person: Person }[] | null
  },
  meId: string,
  activity: ActivityBody
) => {
  const payer = payment.payers?.[0]?.person
  const recipient = payment.shares?.[0]?.person
  if (
    payment.kind !== "payment" ||
    payment.id !== activity.expense_id ||
    payment.deleted_at ||
    !payer ||
    !recipient
  ) {
    return null
  }
  return {
    payer: displayName(payer, meId),
    recipient: midSentenceName(recipient, meId),
  }
}

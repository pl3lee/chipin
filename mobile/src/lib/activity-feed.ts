import type { ActivityBody } from "@chipin/core/generated/model"
import { dayKey, formatDayLabel } from "./date"

export type ActivityDay =
  | { activities: ActivityBody[]; key: string; kind: "day"; label: string }
  | { activities: ActivityBody[]; key: string; kind: "new" }

export const unreadActivityIds = (
  activities: readonly ActivityBody[]
): string[] =>
  activities.filter((activity) => !activity.read).map((activity) => activity.id)

export const groupActivitiesByDay = (
  activities: readonly ActivityBody[],
  now: Date
): ActivityDay[] => {
  const days: ActivityDay[] = []
  const byKey = new Map<string, Extract<ActivityDay, { kind: "day" }>>()

  for (const activity of activities) {
    const key = dayKey(activity.created_at)
    let day = byKey.get(key)
    if (!day) {
      day = {
        activities: [],
        key,
        kind: "day",
        label: formatDayLabel(activity.created_at, now),
      }
      byKey.set(key, day)
      days.push(day)
    }
    day.activities.push(activity)
  }

  return days
}

export const cachedCommentActivity = (
  feeds: readonly (
    | {
        pages: readonly {
          data: { activities: readonly ActivityBody[] | null }
        }[]
      }
    | undefined
  )[],
  activityId: string,
  expenseId: string
) => {
  for (const feed of feeds) {
    for (const page of feed?.pages ?? []) {
      const event = page.data.activities?.find(
        (activity) =>
          activity.id === activityId &&
          activity.expense_id === expenseId &&
          activity.kind === "comment_added"
      )
      if (event) {
        return event
      }
    }
  }
}

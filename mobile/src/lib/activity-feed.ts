import type { ActivityBody } from "@chipin/core/generated/model"
import { dayKey, formatDayLabel } from "./date"

export type ActivityDay = {
  activities: ActivityBody[]
  fresh?: boolean
  key: string
  label: string
}

export const unreadActivityIds = (
  activities: readonly ActivityBody[]
): string[] =>
  activities.filter((activity) => !activity.read).map((activity) => activity.id)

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

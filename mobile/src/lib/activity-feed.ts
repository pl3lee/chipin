import type { ActivityBody } from "@/generated/api/model"

export type ActivityTarget =
  | { id: string; kind: "expense" }
  | { id: string; kind: "friend" }
  | { id: string; kind: "group" }

export const unreadActivityIds = (
  activities: readonly ActivityBody[]
): string[] =>
  activities.filter((activity) => !activity.read).map((activity) => activity.id)

export const activityTarget = (
  activity: ActivityBody,
  meId: string
): ActivityTarget | null => {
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

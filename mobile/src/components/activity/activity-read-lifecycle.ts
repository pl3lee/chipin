import type { ActivityReads } from "@chipin/core/activity-reads"
import type { ActivityBody } from "@chipin/core/generated/model"

export type ActivityTabNavigationState =
  | {
      readonly index: number
      readonly routes: readonly { readonly name?: string }[]
    }
  | undefined

export const isActivityTabSelected = (
  state: ActivityTabNavigationState
): boolean => state?.routes[state.index]?.name === "activity"

export type ActivityTabTransition = {
  flush: boolean
  invalidate: boolean
}

export const activityTabTransition = (
  previousSelected: boolean,
  selected: boolean
): ActivityTabTransition => ({
  flush: previousSelected && !selected,
  invalidate: !previousSelected && selected,
})

export const noteCommittedActivityFeed = (
  reads: Pick<ActivityReads, "noteShown">,
  activities: readonly ActivityBody[],
  selected: boolean
): void => {
  if (selected) {
    reads.noteShown(activities)
  }
}

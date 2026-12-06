import type { QueryObserverResult } from "@tanstack/react-query"

/** The shape TanStack gives a query's `refetch`. */
export type Refetch = () => Promise<QueryObserverResult<unknown, unknown>>

export type PullToRefreshState = {
  running: number
}

export type PullToRefreshEvent = { type: "pull" } | { type: "settled" }

export const initialPullToRefreshState: PullToRefreshState = { running: 0 }

export const pullToRefreshReducer = (
  state: PullToRefreshState,
  event: PullToRefreshEvent
): PullToRefreshState => {
  switch (event.type) {
    case "pull":
      return { running: state.running + 1 }
    case "settled":
      return { running: Math.max(state.running - 1, 0) }
  }
}

export const isRefreshing = (state: PullToRefreshState): boolean =>
  state.running > 0

/** How long a pull's end animation may keep holding a scroll view's top inset. */
export const PULL_SETTLE_REMOUNT_MS = 1000

/**
 * Whether a screen that lost focus at `blurAt` comes back holding a top inset
 * left by a pull: iOS adds one to the scroll view while a `UIRefreshControl`
 * refreshes or animates its end, and keeps it when the control goes away in that
 * state, so the scroll view has to be mounted again on return
 * (https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/React/Fabric/Mounting/ComponentViews/ScrollView/RCTPullToRefreshViewComponentView.mm).
 */
export const needsRemountOnReturn = (
  state: PullToRefreshState,
  settledAt: number | null,
  blurAt: number
): boolean =>
  isRefreshing(state) ||
  (settledAt !== null && blurAt - settledAt < PULL_SETTLE_REMOUNT_MS)

/** Runs a pull's refetches together; a failed one still ends the pull. */
export const runRefetches = async (
  refetchQueries: readonly (() => Promise<unknown>)[],
  settled: () => void = () => undefined
): Promise<void> => {
  await Promise.allSettled(refetchQueries.map((refetch) => refetch()))
  settled()
}

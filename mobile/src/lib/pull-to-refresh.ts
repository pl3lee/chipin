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

/** Runs a pull's refetches together; a failed one still ends the pull. */
export const runRefetches = async (
  refetchQueries: readonly (() => Promise<unknown>)[],
  settled: () => void = () => undefined
): Promise<void> => {
  await Promise.allSettled(refetchQueries.map((refetch) => refetch()))
  settled()
}

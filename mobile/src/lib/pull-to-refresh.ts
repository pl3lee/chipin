import type { QueryObserverResult } from "@tanstack/react-query"

/** The shape TanStack gives a query's `refetch`. */
export type Refetch = () => Promise<QueryObserverResult<unknown, unknown>>

export type PullToRefreshState = {
  focused: boolean
  running: number
  waiting: boolean
}

export type PullToRefreshEvent =
  | { type: "pull" }
  | { type: "settled" }
  | { type: "focusChanged"; focused: boolean }

export const initialPullToRefreshState: PullToRefreshState = {
  focused: false,
  running: 0,
  waiting: false,
}

export const pullToRefreshReducer = (
  state: PullToRefreshState,
  event: PullToRefreshEvent
): PullToRefreshState => {
  switch (event.type) {
    case "pull":
      return { ...state, running: state.running + 1, waiting: false }
    case "settled": {
      const running = Math.max(state.running - 1, 0)
      if (running > 0) {
        return { ...state, running }
      }
      // iOS ignores a stop it receives while the control is off screen, so the
      // spinner waits for the screen to come back before it stops itself
      // (https://tanstack.com/query/latest/docs/framework/react/react-native).
      return { ...state, running, waiting: !state.focused }
    }
    case "focusChanged":
      return {
        ...state,
        focused: event.focused,
        waiting: event.focused ? false : state.waiting,
      }
  }
}

export const isRefreshing = (state: PullToRefreshState): boolean =>
  state.running > 0 || state.waiting

/** Runs a pull's refetches together; a failed one still ends the pull. */
export const runRefetches = async (
  refetchQueries: readonly (() => Promise<unknown>)[],
  settled: () => void
): Promise<void> => {
  await Promise.allSettled(refetchQueries.map((refetch) => refetch()))
  settled()
}

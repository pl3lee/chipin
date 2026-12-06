import { useFocusEffect } from "expo-router"
import { useCallback, useEffect, useReducer, useRef } from "react"

import {
  initialPullToRefreshState,
  isRefreshing,
  pullToRefreshReducer,
  type Refetch,
  runRefetches,
} from "./pull-to-refresh"

export function usePullToRefresh(refetchQueries: readonly Refetch[]): {
  onRefresh: () => void
  refreshing: boolean
} {
  const [state, dispatch] = useReducer(
    pullToRefreshReducer,
    initialPullToRefreshState
  )
  const mounted = useRef(true)
  const refetches = useRef(refetchQueries)

  useEffect(() => {
    refetches.current = refetchQueries
  }, [refetchQueries])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      dispatch({ focused: true, type: "focusChanged" })
      return () => dispatch({ focused: false, type: "focusChanged" })
    }, [])
  )

  const onRefresh = useCallback(() => {
    dispatch({ type: "pull" })
    void runRefetches(refetches.current, () => {
      if (mounted.current) {
        dispatch({ type: "settled" })
      }
    })
  }, [])

  return { onRefresh, refreshing: isRefreshing(state) }
}

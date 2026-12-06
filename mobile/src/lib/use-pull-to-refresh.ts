import { useFocusEffect } from "expo-router"
import { useCallback, useEffect, useReducer, useRef, useState } from "react"

import {
  initialPullToRefreshState,
  isRefreshing,
  pullToRefreshReducer,
  type Refetch,
  runRefetches,
} from "./pull-to-refresh"

export type PullToRefresh = {
  controlKey: number
  onRefresh: () => void
  refreshing: boolean
}

export function usePullToRefresh(
  refetchQueries: readonly Refetch[]
): PullToRefresh {
  const [state, dispatch] = useReducer(
    pullToRefreshReducer,
    initialPullToRefreshState
  )
  const [controlKey, setControlKey] = useState(0)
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
      // iOS keeps a UIRefreshControl that was mid-animation when its screen left
      // the window, so a new key remounts it on the way back
      // (https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/React/Fabric/Mounting/ComponentViews/ScrollView/RCTPullToRefreshViewComponentView.mm).
      setControlKey((key) => key + 1)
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

  return { controlKey, onRefresh, refreshing: isRefreshing(state) }
}

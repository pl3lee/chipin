import { useFocusEffect } from "expo-router"
import type { ReactElement } from "react"
import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import type { RefreshControlProps } from "react-native"
import { RefreshControl } from "react-native"

import { useTheme } from "@/theme/use-theme"

import {
  initialPullToRefreshState,
  isRefreshing,
  pullToRefreshReducer,
  type Refetch,
  runRefetches,
} from "./pull-to-refresh"

export type PullToRefresh = {
  /** The screen's `RefreshControl`, mounted under a key that changes on focus. */
  control: ReactElement<RefreshControlProps>
  /** Runs the same refetches as a pull, without showing its spinner. */
  retry: () => void
}

export function usePullToRefresh(
  refetchQueries: readonly Refetch[]
): PullToRefresh {
  const { colors } = useTheme()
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
      // iOS keeps a UIRefreshControl that was mid-animation when its screen left
      // the window, so a new key remounts it on the way back
      // (https://github.com/facebook/react-native/blob/v0.88.1/packages/react-native/React/Fabric/Mounting/ComponentViews/ScrollView/RCTPullToRefreshViewComponentView.mm).
      setControlKey((key) => key + 1)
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

  const retry = useCallback(() => {
    void runRefetches(refetches.current)
  }, [])

  const control = (
    <RefreshControl
      colors={[colors.accent]}
      key={controlKey}
      onRefresh={onRefresh}
      refreshing={isRefreshing(state)}
      tintColor={colors.accent}
    />
  )

  return { control, retry }
}

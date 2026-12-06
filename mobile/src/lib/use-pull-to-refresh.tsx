import { useFocusEffect } from "expo-router"
import type { ReactElement } from "react"
import { useCallback, useEffect, useReducer, useRef, useState } from "react"
import type { RefreshControlProps } from "react-native"
import { RefreshControl } from "react-native"

import { useTheme } from "@/theme/use-theme"

import {
  initialPullToRefreshState,
  isRefreshing,
  needsRemountOnReturn,
  pullToRefreshReducer,
  type Refetch,
  runRefetches,
} from "./pull-to-refresh"

export type PullToRefresh = {
  /** The screen's `RefreshControl`; it remounts with the scroll view around it. */
  control: ReactElement<RefreshControlProps>
  /**
   * The key of the scroll view that holds `control`. It changes when the screen
   * comes back from a pull that was running or had just settled as it lost
   * focus, which drops the top inset iOS leaves behind, and holds still on a
   * normal tab switch so the scroll position survives it.
   */
  scrollKey: number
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
  const [scrollKey, setScrollKey] = useState(0)
  const mounted = useRef(true)
  const refetches = useRef(refetchQueries)
  const runningPulls = useRef(0)
  const settledAt = useRef<number | null>(null)
  const remountOnReturn = useRef(false)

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
      if (remountOnReturn.current) {
        remountOnReturn.current = false
        settledAt.current = null
        setScrollKey((key) => key + 1)
      }

      return () => {
        remountOnReturn.current = needsRemountOnReturn(
          runningPulls.current > 0,
          settledAt.current,
          Date.now()
        )
      }
    }, [])
  )

  const onRefresh = useCallback(() => {
    runningPulls.current += 1
    dispatch({ type: "pull" })
    void runRefetches(refetches.current, () => {
      if (mounted.current) {
        runningPulls.current = Math.max(runningPulls.current - 1, 0)
        settledAt.current = Date.now()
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
      onRefresh={onRefresh}
      refreshing={isRefreshing(state)}
      tintColor={colors.accent}
    />
  )

  return { control, retry, scrollKey }
}

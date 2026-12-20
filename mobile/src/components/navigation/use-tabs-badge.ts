import { useQueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import { useEffect } from "react"

import { useGetV1ActivityUnreadCount } from "@/generated/api/client"
import { unreadCountQueryFn } from "@/lib/activity-reads"
import { successData } from "@/lib/api-response"

import { unreadBadgeValue } from "./tabs"

export const useTabsBadge = () => {
  const queryClient = useQueryClient()
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: {
      queryFn: unreadCountQueryFn(queryClient),
      refetchInterval: 60_000,
      refetchOnWindowFocus: true,
    },
  })
  const unreadCount = successData(unreadQuery.data?.data)?.count

  useEffect(() => {
    if (unreadCount === undefined) {
      return
    }
    Notifications.setBadgeCountAsync(unreadCount).catch(() => undefined)
  }, [unreadCount])

  return {
    badgeValue: unreadBadgeValue(unreadCount),
    unread: unreadCount ?? 0,
  }
}

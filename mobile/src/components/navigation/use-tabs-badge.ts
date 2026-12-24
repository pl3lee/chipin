import { useQueryClient } from "@tanstack/react-query"
import { createElement } from "react"

import { useGetV1ActivityUnreadCount } from "@/generated/api/client"
import { unreadCountQueryFn } from "@/lib/activity-reads"
import { successData } from "@/lib/api-response"

import { unreadBadgeValue } from "./tabs"
import { UnreadBadgeSync } from "./unread-badge-sync"

export const useTabsBadge = () => {
  const queryClient = useQueryClient()
  const query = useGetV1ActivityUnreadCount({
    query: {
      queryFn: unreadCountQueryFn(queryClient),
      refetchInterval: 60_000,
      refetchOnWindowFocus: true,
    },
  })
  const unreadCount = successData(query.data?.data)?.count

  return {
    badgeValue: unreadBadgeValue(unreadCount),
    sync: createElement(UnreadBadgeSync, { count: unreadCount }),
    unread: unreadCount ?? 0,
  }
}

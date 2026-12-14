import { useQueryClient } from "@tanstack/react-query"

import { unreadCountQueryFn } from "~/features/activity/activity-reads"
import {
  useGetV1ActivityUnreadCount,
  useGetV1Groups,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"

import type { ShellSnapshot } from "./loader.server"
import { buildShellData, type ShellData, type ShellMe } from "./shell-data"

export const useShellData = (
  me: ShellMe,
  snapshot: ShellSnapshot
): ShellData => {
  const groupsQuery = useGetV1Groups(undefined, {
    query: {
      initialData: {
        data: { groups: snapshot.groups ?? [] },
        headers: new Headers(),
        status: 200,
      },
      initialDataUpdatedAt: snapshot.fetchedAt,
    },
  })
  const queryClient = useQueryClient()
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: {
      queryFn: unreadCountQueryFn(queryClient),
      initialData: {
        data: { count: snapshot.unreadCount ?? 0 },
        headers: new Headers(),
        status: 200,
      },
      initialDataUpdatedAt: snapshot.fetchedAt,
      refetchInterval: 60_000,
      refetchOnWindowFocus: true,
    },
  })

  return buildShellData({
    groups: successData(groupsQuery.data?.data)?.groups ?? [],
    me,
    unreadCount: successData(unreadQuery.data?.data)?.count ?? 0,
  })
}

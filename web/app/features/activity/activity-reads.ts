import { ActivityReads } from "@chipin/core/activity-reads"
import type { InfiniteData, QueryClient } from "@tanstack/react-query"
import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
  type getV1ActivityResponse,
  type getV1ActivityUnreadCountResponse,
  postV1ActivityRead,
} from "~/generated/api/client"

const byClient = new WeakMap<QueryClient, ActivityReads>()

export const activityReadsFor = (queryClient: QueryClient): ActivityReads => {
  const existing = byClient.get(queryClient)
  if (existing) {
    return existing
  }
  const reads = new ActivityReads({
    cancel: () =>
      queryClient.cancelQueries({ queryKey: getGetV1ActivityQueryKey() }),
    patchCount: (fn) => {
      queryClient.setQueryData<getV1ActivityUnreadCountResponse>(
        getGetV1ActivityUnreadCountQueryKey(),
        (old) =>
          old?.status === 200
            ? { ...old, data: { count: fn(old.data.count) } }
            : old
      )
    },
    patchFeeds: (fn) => {
      queryClient.setQueriesData<InfiniteData<getV1ActivityResponse>>(
        { queryKey: getGetV1ActivityQueryKey() },
        (old) => {
          if (!old) {
            return old
          }
          const valid = old.pages.flatMap((page) =>
            page.status === 200 && page.data.activities !== null
              ? [page.data.activities]
              : []
          )
          const next = fn(valid)
          let index = 0
          return {
            ...old,
            pages: old.pages.map((page) => {
              if (page.status !== 200 || page.data.activities === null) {
                return page
              }
              const activities = next[index] ?? page.data.activities
              index += 1
              return { ...page, data: { ...page.data, activities } }
            }),
          }
        }
      )
    },
    post: async (ids, keepalive) => {
      await postV1ActivityRead(ids === null ? {} : { activity_ids: [...ids] }, {
        keepalive,
      })
    },
    refresh: () => {
      void queryClient.invalidateQueries()
    },
  })
  byClient.set(queryClient, reads)
  return reads
}

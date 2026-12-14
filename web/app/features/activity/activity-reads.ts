import { ActivityReads } from "@chipin/core/activity-reads"
import type { GetV1ActivityParams } from "@chipin/core/generated/model"
import type { InfiniteData, QueryClient } from "@tanstack/react-query"
import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
  getV1Activity,
  type getV1ActivityResponse,
  getV1ActivityUnreadCount,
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
      Promise.all([
        queryClient.cancelQueries({ queryKey: getGetV1ActivityQueryKey() }),
        queryClient.cancelQueries({
          queryKey: getGetV1ActivityUnreadCountQueryKey(),
        }),
      ]).then(() => undefined),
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
          if (!old || !Array.isArray((old as { pages?: unknown }).pages)) {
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
    refreshFeed: () => {
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityQueryKey(),
      })
    },
  })
  byClient.set(queryClient, reads)
  return reads
}

export const unreadCountQueryFn =
  (queryClient: QueryClient) =>
  async ({ signal }: { signal: AbortSignal }) => {
    const reads = activityReadsFor(queryClient)
    await reads.whenIdle()
    const response = await getV1ActivityUnreadCount({ signal })
    if (response?.status === 200) {
      reads.serverCount(response.data.count)
    }
    return response
  }

export const activityFeedQueryFn =
  (queryClient: QueryClient, params?: GetV1ActivityParams) =>
  async ({
    pageParam,
    signal,
  }: {
    pageParam?: string
    signal: AbortSignal
  }) => {
    const reads = activityReadsFor(queryClient)
    await reads.whenIdle()
    return getV1Activity(
      {
        ...(params ?? {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      },
      { signal }
    )
  }

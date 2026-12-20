import {
  optimisticCommentAuthor,
  resetExpenseComments,
  sendExpenseComment,
} from "@chipin/core/comments"
import type { CommentBody, Person } from "@chipin/core/generated/model"
import { QueryClient } from "@tanstack/react-query"
import { describe, expect, it, vi } from "vitest"

import {
  getGetV1ExpensesByExpenseIdCommentsQueryKey,
  type getV1ExpensesByExpenseIdCommentsResponse,
} from "~/generated/api/client"

import {
  commentsFor,
  commentsQueryFn,
  pruneCommentsByAuthor,
  updateCachedComments,
} from "./comments-cache"

const me: Person = {
  avatar_url: "/v1/avatars/me",
  email: "sam@example.com",
  id: "me-id",
  is_deleted: false,
  is_placeholder: false,
  name: "Sam Rivera",
}

const friend: Person = {
  avatar_url: "",
  email: null,
  id: "friend-id",
  is_deleted: false,
  is_placeholder: false,
  name: "Alex Friend",
}

const comment = (
  id: string,
  body: string,
  author: Person = friend
): CommentBody => ({
  author,
  body,
  created_at: "2026-11-26T10:00:00.000Z",
  id,
})

const response = (
  comments: readonly CommentBody[]
): getV1ExpensesByExpenseIdCommentsResponse => ({
  data: { comments: [...comments] },
  headers: new Headers(),
  status: 200,
})

const cachedIds = (queryClient: QueryClient, expenseId: string): string[] => {
  const cached =
    queryClient.getQueryData<getV1ExpensesByExpenseIdCommentsResponse>(
      getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    )
  return cached?.status === 200
    ? (cached.data.comments ?? []).map((row) => row.id)
    : []
}

const until = async (condition: () => boolean) => {
  for (let step = 0; step < 50 && !condition(); step += 1) {
    await Promise.resolve()
  }
  expect(condition()).toBe(true)
}

const deferred = <T>() => {
  let resolve: (value: T) => void = () => undefined
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

describe("web expense comment cache", () => {
  it("defers invalidation and refetch reads until the post reconciles repeated text", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const expenseId = "expense-web"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    let server = [comment("c1", "Same text"), comment("c2", "Two")]
    const read = vi.fn(async () => response(server))
    await queryClient.fetchQuery({
      queryFn: commentsQueryFn(queryClient, expenseId, read),
      queryKey: key,
    })
    const post = deferred<CommentBody>()
    const refresh = vi.fn(() =>
      queryClient.invalidateQueries({ queryKey: key, refetchType: "all" })
    )
    const sending = sendExpenseComment({
      author: optimisticCommentAuthor(me),
      body: "Same text",
      cancelReads: () => queryClient.cancelQueries({ queryKey: key }),
      comments: commentsFor(queryClient),
      createdAt: "2026-11-26T10:30:00.000Z",
      expenseId,
      id: "optimistic-same",
      post: () => post.promise,
      refresh,
      updateComments: (update) =>
        updateCachedComments(queryClient, expenseId, update),
    })

    await until(() =>
      cachedIds(queryClient, expenseId).includes("optimistic-same")
    )
    const invalidated = queryClient.invalidateQueries({
      queryKey: key,
      refetchType: "all",
    })
    const refetched = queryClient.refetchQueries({ queryKey: key, type: "all" })
    await Promise.resolve()
    await Promise.resolve()
    expect(read).toHaveBeenCalledTimes(1)

    const saved = comment("c4", "Same text", me)
    server = [...server, saved]
    post.resolve(saved)
    await sending
    await Promise.allSettled([invalidated, refetched])
    await queryClient.refetchQueries({ queryKey: key, type: "all" })

    expect(refresh).toHaveBeenCalledTimes(1)
    expect(cachedIds(queryClient, expenseId)).toEqual(["c1", "c2", "c4"])
  })

  it("drops a delayed old-session post after the boundary closes the cache", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const expenseId = "expense-web-session"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    queryClient.setQueryData(key, response([comment("c1", "One")]))
    const post = deferred<CommentBody>()
    const refresh = vi.fn(() =>
      queryClient.invalidateQueries({ queryKey: key, refetchType: "all" })
    )
    const sending = sendExpenseComment({
      author: optimisticCommentAuthor(me),
      body: "Old session late",
      cancelReads: () => queryClient.cancelQueries({ queryKey: key }),
      comments: commentsFor(queryClient),
      createdAt: "2026-11-26T10:32:00.000Z",
      expenseId,
      id: "optimistic-old",
      post: () => post.promise,
      refresh,
      updateComments: (update) =>
        updateCachedComments(queryClient, expenseId, update),
    })

    await until(() =>
      cachedIds(queryClient, expenseId).includes("optimistic-old")
    )
    queryClient.clear()
    resetExpenseComments(queryClient)
    queryClient.setQueryData(
      key,
      response([comment("next-account", "Next account")])
    )
    post.resolve(comment("saved-old", "Old session late", me))
    await sending

    expect(cachedIds(queryClient, expenseId)).toEqual(["next-account"])
    expect(refresh).not.toHaveBeenCalled()
  })

  it("prunes a blocked author from cached comments immediately and keeps the pending row", () => {
    const queryClient = new QueryClient()
    const expenseId = "expense-web-blocked"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    queryClient.setQueryData(
      key,
      response([
        comment("blocked", "Hidden", friend),
        comment("kept", "Visible", me),
        comment("optimistic-pending", "Waiting", me),
      ])
    )

    pruneCommentsByAuthor(queryClient, friend.id)

    expect(cachedIds(queryClient, expenseId)).toEqual([
      "kept",
      "optimistic-pending",
    ])
  })

  it("leaves a missing first load untouched instead of fabricating an empty list", () => {
    const queryClient = new QueryClient()
    const expenseId = "expense-web-missing"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    updateCachedComments(queryClient, expenseId, (comments) => [
      ...comments,
      comment("optimistic", "Hi", me),
    ])
    expect(queryClient.getQueryData(key)).toBeUndefined()
  })
})

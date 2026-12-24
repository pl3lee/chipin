import { describe, expect, it, vi } from "vitest"

vi.mock("@/generated/api/client", () => ({
  getGetV1ExpensesByExpenseIdCommentsQueryKey: (expenseId: string) =>
    [`/v1/expenses/${expenseId}/comments`] as const,
  getV1ExpensesByExpenseIdComments: vi.fn(),
}))

import {
  optimisticCommentAuthor,
  resetExpenseComments,
  sendExpenseComment,
} from "@chipin/core/comments"
import type { CommentBody, Person } from "@chipin/core/generated/model"
import { QueryClient } from "@tanstack/react-query"

import {
  getGetV1ExpensesByExpenseIdCommentsQueryKey,
  type getV1ExpensesByExpenseIdCommentsResponse,
} from "@/generated/api/client"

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

const cachedComments = (
  queryClient: QueryClient,
  expenseId: string
): CommentBody[] => {
  const cached =
    queryClient.getQueryData<getV1ExpensesByExpenseIdCommentsResponse>(
      getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    )
  return cached?.status === 200 ? (cached.data.comments ?? []) : []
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

describe("expense comment cache", () => {
  it("defers delayed invalidation and explicit refetch until the post reconciles, keeping repeated text", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const expenseId = "expense-repeated"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    let server = [comment("c1", "Same text"), comment("c2", "Two")]
    const read = vi.fn(async () => response(server))
    await queryClient.fetchQuery({
      queryFn: commentsQueryFn(queryClient, expenseId, read),
      queryKey: key,
    })
    expect(read).toHaveBeenCalledTimes(1)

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
      cachedComments(queryClient, expenseId).some(
        (row) => row.id === "optimistic-same"
      )
    )
    expect(
      cachedComments(queryClient, expenseId).map((row) => [row.id, row.body])
    ).toEqual([
      ["c1", "Same text"],
      ["c2", "Two"],
      ["optimistic-same", "Same text"],
    ])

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
    expect(cachedComments(queryClient, expenseId).map((row) => row.id)).toEqual(
      ["c1", "c2", "c4"]
    )
    expect(
      cachedComments(queryClient, expenseId).map((row) => row.body)
    ).toEqual(["Same text", "Two", "Same text"])
  })

  it("cancels an overlapping read before inserting the optimistic row", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const expenseId = "expense-overlap"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    let server = [comment("c1", "One")]
    let holdRead = false
    let releaseRead: () => void = () => undefined
    const read = vi.fn(async () => {
      if (holdRead) {
        await new Promise<void>((resolve) => {
          releaseRead = resolve
        })
      }
      return response(server)
    })
    const queryFn = commentsQueryFn(queryClient, expenseId, read)
    await queryClient.fetchQuery({ queryKey: key, queryFn })
    expect(read).toHaveBeenCalledTimes(1)

    holdRead = true
    const staleRefetch = queryClient.refetchQueries({
      queryKey: key,
      type: "all",
    })
    await until(() => read.mock.calls.length === 2)

    const post = deferred<CommentBody>()
    const sending = sendExpenseComment({
      author: optimisticCommentAuthor(me),
      body: "Two",
      cancelReads: () => queryClient.cancelQueries({ queryKey: key }),
      comments: commentsFor(queryClient),
      createdAt: "2026-11-26T10:31:00.000Z",
      expenseId,
      id: "optimistic-two",
      post: () => post.promise,
      refresh: () => queryClient.invalidateQueries({ queryKey: key }),
      updateComments: (update) =>
        updateCachedComments(queryClient, expenseId, update),
    })

    await until(() =>
      cachedComments(queryClient, expenseId).some(
        (row) => row.id === "optimistic-two"
      )
    )
    releaseRead()
    holdRead = false
    await staleRefetch
    expect(cachedComments(queryClient, expenseId).map((row) => row.id)).toEqual(
      ["c1", "optimistic-two"]
    )

    const saved = comment("c2", "Two", me)
    server = [...server, saved]
    post.resolve(saved)
    await sending
    await queryClient.refetchQueries({ queryKey: key, type: "all" })
    expect(cachedComments(queryClient, expenseId).map((row) => row.id)).toEqual(
      ["c1", "c2"]
    )
  })

  it("does not seed the next account or refresh after a clear-during-post", async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const expenseId = "expense-owner"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    queryClient.setQueryData(key, response([comment("c1", "Old account")]))
    let currentOwner = 1
    const post = deferred<CommentBody>()
    const refresh = vi.fn(() =>
      queryClient.invalidateQueries({ queryKey: key, refetchType: "all" })
    )
    const isCurrent = () => currentOwner === 1
    const sending = sendExpenseComment({
      author: optimisticCommentAuthor(me),
      body: "Old account late",
      cancelReads: () => queryClient.cancelQueries({ queryKey: key }),
      comments: commentsFor(queryClient),
      createdAt: "2026-11-26T10:32:00.000Z",
      expenseId,
      id: "optimistic-old",
      isCurrent,
      post: () => post.promise,
      refresh,
      updateComments: (update) => {
        if (isCurrent()) {
          updateCachedComments(queryClient, expenseId, update)
        }
      },
    })

    await until(() =>
      cachedComments(queryClient, expenseId).some(
        (row) => row.id === "optimistic-old"
      )
    )
    currentOwner = 2
    queryClient.clear()
    resetExpenseComments(queryClient)
    const readNext = vi.fn(async () =>
      response([comment("next-account", "Next account")])
    )
    const nextFetch = queryClient.fetchQuery({
      queryFn: commentsQueryFn(queryClient, expenseId, readNext),
      queryKey: key,
    })
    let readFailure: unknown = null
    try {
      await until(() => readNext.mock.calls.length === 1)
    } catch (error) {
      readFailure = error
    }
    post.resolve(comment("saved-old", "Old account late", me))
    await sending
    await nextFetch
    if (readFailure) {
      throw readFailure
    }

    expect(readNext).toHaveBeenCalledTimes(1)
    expect(cachedComments(queryClient, expenseId).map((row) => row.id)).toEqual(
      ["next-account"]
    )
    expect(refresh).not.toHaveBeenCalled()
  })

  it("prunes a blocked author from cached comments immediately and keeps the pending row", () => {
    const queryClient = new QueryClient()
    const expenseId = "expense-blocked"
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

    expect(cachedComments(queryClient, expenseId).map((row) => row.id)).toEqual(
      ["kept", "optimistic-pending"]
    )
  })

  it("does not fabricate a successful empty list when the first load is missing or failed", async () => {
    const queryClient = new QueryClient()
    const expenseId = "expense-missing"
    const key = getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId)
    updateCachedComments(queryClient, expenseId, (comments) => [
      ...comments,
      comment("optimistic", "Hi", me),
    ])
    expect(queryClient.getQueryData(key)).toBeUndefined()

    const failed = {
      data: { key: "comments_unavailable" },
      headers: new Headers(),
      status: 500 as const,
    }
    queryClient.setQueryData(key, failed)
    updateCachedComments(queryClient, expenseId, (comments) => [
      ...comments,
      comment("optimistic", "Hi", me),
    ])
    expect(queryClient.getQueryData(key)).toEqual(failed)
  })
})

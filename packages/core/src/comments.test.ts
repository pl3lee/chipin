import { describe, expect, it, vi } from "vitest"

import { avatarInitials } from "./avatar"
import {
  appendComment,
  commentDraftAfterFailure,
  isOptimisticComment,
  listComments,
  optimisticComment,
  optimisticCommentAuthor,
  optimisticCommentId,
  reconcileComment,
  removeComment,
  sendExpenseComment,
  updateCommentListBody,
} from "./comments"
import type {
  CommentBody,
  ListCommentsResponseBody,
  Person,
} from "./generated/model"

const me: Person = {
  avatar_url: "/v1/avatars/me",
  email: "sam@example.com",
  id: "me-id",
  is_deleted: false,
  is_placeholder: false,
  name: "Sam Rivera",
}

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const comment = (
  id: string,
  body: string,
  author: Person = person("friend", "Alex Friend")
): CommentBody => ({
  author,
  body,
  created_at: "2026-11-26T10:00:00.000Z",
  id,
})

const bodyWith = (
  comments: readonly CommentBody[] | null
): ListCommentsResponseBody => ({ comments: [...(comments ?? [])] })

describe("expense comments", () => {
  it("shows the signed-in person's usual avatar on the optimistic row", () => {
    const author = optimisticCommentAuthor(me, "fallback-id")
    const optimistic = optimisticComment({
      author,
      body: "Looks good.",
      createdAt: "2026-11-26T10:30:00.000Z",
      id: "optimistic-1",
    })

    expect(optimistic.author).toEqual(me)
    expect(avatarInitials(optimistic.author.name)).toBe(avatarInitials(me.name))
    expect(isOptimisticComment(optimistic)).toBe(true)
    expect(isOptimisticComment(comment("saved", "Looks good."))).toBe(false)
  })

  it("keeps repeated comment text as separate rows and reconciles by id", () => {
    const first = optimisticComment({
      author: me,
      body: "Same text",
      createdAt: "2026-11-26T10:30:00.000Z",
      id: "optimistic-a",
    })
    const second = optimisticComment({
      author: me,
      body: "Same text",
      createdAt: "2026-11-26T10:31:00.000Z",
      id: "optimistic-b",
    })
    const withRepeats = appendComment(
      appendComment([comment("old", "Same text")], first),
      second
    )
    const savedFirst = comment("saved-a", "Same text", me)
    const reconciled = reconcileComment(withRepeats, first.id, savedFirst)

    expect(reconciled.map((row) => row.id)).toEqual([
      "old",
      "saved-a",
      "optimistic-b",
    ])
    expect(reconciled.map((row) => row.body)).toEqual([
      "Same text",
      "Same text",
      "Same text",
    ])
  })

  it("reconciles an optimistic row with the POST result before a delayed refetch", async () => {
    const initial = [
      comment("c1", "One"),
      comment("c2", "Two"),
      comment("c3", "Three"),
    ]
    let cached = [...initial]
    let resolvePost: (value: CommentBody) => void = () => undefined
    let resolveRefresh: (value: CommentBody[]) => void = () => undefined
    const post = new Promise<CommentBody>((resolve) => {
      resolvePost = resolve
    })
    const refresh = new Promise<CommentBody[]>((resolve) => {
      resolveRefresh = resolve
    })
    const listBody = bodyWith(initial)
    const updateComments = (
      update: (comments: readonly CommentBody[]) => CommentBody[]
    ) => {
      const next = updateCommentListBody(listBody, update)
      listBody.comments = next.comments
      cached = listComments(listBody)
    }
    const invalidate = vi.fn(() => refresh)

    const sending = sendExpenseComment({
      author: optimisticCommentAuthor(me, me.id),
      body: "Four",
      createdAt: "2026-11-26T10:30:00.000Z",
      id: optimisticCommentId(1, 1000),
      cancelReads: vi.fn(),
      updateComments,
      post: () => post,
      refresh: invalidate,
    })

    expect(cached.map((row) => row.id)).toEqual([
      "c1",
      "c2",
      "c3",
      "optimistic-1000-1",
    ])
    expect(cached[3]?.author).toEqual(me)
    expect(avatarInitials(cached[3]?.author.name ?? "")).toBe(
      avatarInitials(me.name)
    )

    const saved = comment("c4", "Four", me)
    resolvePost(saved)
    await sending

    expect(cached.map((row) => row.id)).toEqual(["c1", "c2", "c3", "c4"])
    expect(invalidate).toHaveBeenCalledTimes(1)

    resolveRefresh([...cached])
    await refresh
    expect(cached).toHaveLength(4)
    expect(new Set(cached.map((row) => row.id)).size).toBe(4)
  })

  it("rolls back only the failed row, restores a rejected draft, and protects newer typing", async () => {
    const other = optimisticComment({
      author: me,
      body: "Keep me",
      createdAt: "2026-11-26T10:30:00.000Z",
      id: "optimistic-other",
    })
    let cached = [comment("c1", "One"), other]
    const updateComments = (
      update: (comments: readonly CommentBody[]) => CommentBody[]
    ) => {
      cached = update(cached)
    }
    const error = new Error("comment rejected")
    const refresh = vi.fn()

    await expect(
      sendExpenseComment({
        author: optimisticCommentAuthor(me, me.id),
        body: "Rejected",
        createdAt: "2026-11-26T10:31:00.000Z",
        id: "optimistic-rejected",
        cancelReads: vi.fn(),
        updateComments,
        post: async () => {
          throw error
        },
        refresh,
      })
    ).rejects.toBe(error)

    expect(cached.map((row) => row.id)).toEqual(["c1", "optimistic-other"])
    expect(refresh).not.toHaveBeenCalled()
    expect(commentDraftAfterFailure("", "Rejected")).toBe("Rejected")
    expect(commentDraftAfterFailure("Newer text", "Rejected")).toBe(
      "Newer text"
    )
  })

  it("keeps the reconciled comment and clears the send when refresh fails", async () => {
    let cached = [comment("c1", "One")]
    const updateComments = (
      update: (comments: readonly CommentBody[]) => CommentBody[]
    ) => {
      cached = update(cached)
    }
    const refresh = vi.fn(() => Promise.reject(new Error("refresh failed")))

    await expect(
      sendExpenseComment({
        author: optimisticCommentAuthor(me, me.id),
        body: "Still saved",
        createdAt: "2026-11-26T10:31:00.000Z",
        id: "optimistic-saved",
        cancelReads: vi.fn(),
        updateComments,
        post: async () => comment("c2", "Still saved", me),
        refresh,
      })
    ).resolves.toBeUndefined()

    expect(refresh).toHaveBeenCalledTimes(1)
    expect(cached.map((row) => row.id)).toEqual(["c1", "c2"])
    expect(removeComment(cached, "c2").map((row) => row.id)).toEqual(["c1"])
  })
})

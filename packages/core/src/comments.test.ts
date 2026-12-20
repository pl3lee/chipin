import { describe, expect, it, vi } from "vitest"

import { avatarInitials } from "./avatar"
import {
  appendComment,
  type CommentWriteInput,
  commentDraftAfterFailure,
  ExpenseComments,
  expenseCommentsFor,
  isOptimisticComment,
  optimisticComment,
  optimisticCommentAuthor,
  readCommentsWhenIdle,
  reconcileComment,
  removeComment,
  removeCommentsByAuthor,
  sendExpenseComment,
} from "./comments"
import type { CommentBody, Person } from "./generated/model"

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

const sendComment = (input: CommentWriteInput & { expenseId?: string }) =>
  sendExpenseComment({
    ...input,
    comments: new ExpenseComments(),
    expenseId: input.expenseId ?? "expense-test",
  })

describe("expense comments", () => {
  it("shows the signed-in person's usual avatar on the optimistic row", () => {
    const author = optimisticCommentAuthor(me)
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

  it("prunes a blocked author without touching pending rows", () => {
    const pending = optimisticComment({
      author: me,
      body: "Waiting",
      createdAt: "2026-11-26T10:30:00.000Z",
      id: "optimistic-pending",
    })
    const comments = [
      comment("blocked", "Hidden", person("blocked", "Blocked Person")),
      pending,
      comment("kept", "Visible", me),
    ]

    expect(
      removeCommentsByAuthor(comments, "blocked").map((row) => row.id)
    ).toEqual(["optimistic-pending", "kept"])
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
      sendComment({
        author: optimisticCommentAuthor(me),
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
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(commentDraftAfterFailure("", "Rejected")).toBe("Rejected")
    expect(commentDraftAfterFailure("Newer text", "Rejected")).toBe(
      "Newer text"
    )
  })

  it("waits for active reads to cancel before inserting and posting", async () => {
    let cached = [comment("c1", "One")]
    let releaseCancel: () => void = () => undefined
    const cancelled = new Promise<void>((resolve) => {
      releaseCancel = resolve
    })
    const post = vi.fn(async () => comment("c2", "Two", me))
    const sending = sendComment({
      author: optimisticCommentAuthor(me),
      body: "Two",
      createdAt: "2026-11-26T10:31:00.000Z",
      id: "optimistic-wait",
      cancelReads: () => cancelled,
      updateComments: (update) => {
        cached = update(cached)
      },
      post,
      refresh: vi.fn(),
    })

    await Promise.resolve()
    expect(cached.map((row) => row.id)).toEqual(["c1"])
    expect(post).not.toHaveBeenCalled()

    releaseCancel()
    await sending
    expect(cached.map((row) => row.id)).toEqual(["c1", "c2"])
    expect(post).toHaveBeenCalledTimes(1)
  })

  it("suppresses a late success write and refresh after ownership changes", async () => {
    let current = true
    let cached = [comment("c1", "One")]
    let finishPost: (saved: CommentBody) => void = () => undefined
    const post = new Promise<CommentBody>((resolve) => {
      finishPost = resolve
    })
    const refresh = vi.fn()
    const sending = sendComment({
      author: optimisticCommentAuthor(me),
      body: "Late",
      createdAt: "2026-11-26T10:32:00.000Z",
      id: "optimistic-late",
      cancelReads: vi.fn(),
      updateComments: (update) => {
        cached = update(cached)
      },
      post: () => post,
      refresh,
      isCurrent: () => current,
    })

    await Promise.resolve()
    current = false
    cached = []
    finishPost(comment("c9", "Late", me))
    await sending

    expect(cached).toEqual([])
    expect(refresh).not.toHaveBeenCalled()
  })

  it("suppresses a late failure write, error and refresh after ownership changes", async () => {
    let current = true
    let cached = [comment("c1", "One")]
    let failPost: (error: Error) => void = () => undefined
    const post = new Promise<CommentBody>((_resolve, reject) => {
      failPost = reject
    })
    const refresh = vi.fn()
    const sending = sendComment({
      author: optimisticCommentAuthor(me),
      body: "Late failure",
      createdAt: "2026-11-26T10:33:00.000Z",
      id: "optimistic-late-failure",
      cancelReads: vi.fn(),
      updateComments: (update) => {
        cached = update(cached)
      },
      post: () => post,
      refresh,
      isCurrent: () => current,
    })

    await Promise.resolve()
    current = false
    cached = []
    failPost(new Error("late failure"))
    await expect(sending).resolves.toBeUndefined()

    expect(cached).toEqual([])
    expect(refresh).not.toHaveBeenCalled()
  })

  it("refreshes after rolling back a failed post", async () => {
    let cached = [comment("c1", "One")]
    const refresh = vi.fn()
    await expect(
      sendComment({
        author: optimisticCommentAuthor(me),
        body: "Rejected",
        createdAt: "2026-11-26T10:34:00.000Z",
        id: "optimistic-rejected-refresh",
        cancelReads: vi.fn(),
        updateComments: (update) => {
          cached = update(cached)
        },
        post: async () => {
          throw new Error("rejected")
        },
        refresh,
      })
    ).rejects.toThrow("rejected")

    expect(cached.map((row) => row.id)).toEqual(["c1"])
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it("refuses to send before the author and initial list are ready", async () => {
    let cached = [comment("c1", "One")]
    const post = vi.fn(async () => comment("c2", "Two", me))
    const refresh = vi.fn()
    await sendComment({
      author: optimisticCommentAuthor(me),
      body: "Blocked",
      createdAt: "2026-11-26T10:35:00.000Z",
      id: "optimistic-blocked",
      cancelReads: vi.fn(),
      updateComments: (update) => {
        cached = update(cached)
      },
      post,
      refresh,
      canSend: () => false,
    })

    expect(cached.map((row) => row.id)).toEqual(["c1"])
    expect(post).not.toHaveBeenCalled()
    expect(refresh).not.toHaveBeenCalled()
  })

  it("reconciles before the settlement refresh reads the list and releases delayed reads", async () => {
    let cached = [comment("c1", "One")]
    let finishPost: (saved: CommentBody) => void = () => undefined
    const post = new Promise<CommentBody>((resolve) => {
      finishPost = resolve
    })
    const comments = new ExpenseComments()
    let refreshSnapshot: string[] | null = null
    let readSnapshot: string[] | null = null
    const sending = comments.send("expense-refresh", {
      author: optimisticCommentAuthor(me),
      body: "Still saved",
      createdAt: "2026-11-26T10:31:00.000Z",
      id: "optimistic-saved",
      cancelReads: vi.fn(),
      updateComments: (update) => {
        cached = update(cached)
      },
      post: () => post,
      refresh: () => {
        refreshSnapshot = cached.map((row) => row.id)
        return Promise.reject(new Error("refresh failed"))
      },
    })

    await Promise.resolve()
    expect(cached.map((row) => row.id)).toEqual(["c1", "optimistic-saved"])
    const delayedRead = comments.whenIdle("expense-refresh").then(() => {
      readSnapshot = cached.map((row) => row.id)
    })
    expect(readSnapshot).toBeNull()

    finishPost(comment("c2", "Still saved", me))
    await expect(sending).resolves.toBeUndefined()
    expect(refreshSnapshot).toEqual(["c1", "c2"])
    await delayedRead
    expect(readSnapshot).toEqual(["c1", "c2"])
    expect(removeComment(cached, "c2").map((row) => row.id)).toEqual(["c1"])
  })

  it("defers overlapping reads until the pending post settles and aborts canceled readers", async () => {
    const comments = expenseCommentsFor({})
    let cached = [comment("c1", "One")]
    let finishPost: (saved: CommentBody) => void = () => undefined
    const post = new Promise<CommentBody>((resolve) => {
      finishPost = resolve
    })
    const sending = comments.send("expense-reads", {
      author: optimisticCommentAuthor(me),
      body: "Four",
      createdAt: "2026-11-26T10:36:00.000Z",
      id: "optimistic-four",
      cancelReads: vi.fn(),
      updateComments: (update) => {
        cached = update(cached)
      },
      post: () => post,
      refresh: vi.fn(),
    })
    await Promise.resolve()
    const reads: string[][] = []
    const firstRead = readCommentsWhenIdle(
      comments,
      "expense-reads",
      undefined,
      async () => {
        reads.push(cached.map((row) => row.id))
      }
    )
    const signal = { aborted: false }
    const canceledRead = readCommentsWhenIdle(
      comments,
      "expense-reads",
      signal,
      async () => {
        reads.push(["should not read"])
      }
    )
    signal.aborted = true
    finishPost(comment("c4", "Four", me))
    await expect(canceledRead).rejects.toThrow("cancelled")
    await sending
    await firstRead
    expect(reads).toEqual([["c1", "c4"]])
  })
})

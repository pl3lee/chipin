import type {
  CommentBody,
  ListCommentsResponseBody,
  Person,
} from "./generated/model"

export const OPTIMISTIC_COMMENT_ID_PREFIX = "optimistic-"

export type CommentAuthor = Pick<
  Person,
  "avatar_url" | "email" | "id" | "is_deleted" | "is_placeholder" | "name"
>

export const isOptimisticComment = (
  comment: Pick<CommentBody, "id">
): boolean => comment.id.startsWith(OPTIMISTIC_COMMENT_ID_PREFIX)

export const optimisticCommentId = (
  sequence: number,
  now = Date.now()
): string => `${OPTIMISTIC_COMMENT_ID_PREFIX}${now}-${sequence}`

export const optimisticCommentAuthor = (me: CommentAuthor): CommentAuthor => ({
  ...me,
})

export const optimisticComment = (input: {
  author: CommentAuthor
  body: string
  createdAt: string
  id: string
}): CommentBody => ({
  author: { ...input.author },
  body: input.body,
  created_at: input.createdAt,
  id: input.id,
})

export const listComments = (
  body: ListCommentsResponseBody | null | undefined
): CommentBody[] => [...(body?.comments ?? [])]

export const updateCommentListBody = (
  body: ListCommentsResponseBody | null | undefined,
  update: (comments: readonly CommentBody[]) => CommentBody[]
): ListCommentsResponseBody => ({
  ...body,
  comments: update(body?.comments ?? []),
})

export const appendComment = (
  comments: readonly CommentBody[],
  comment: CommentBody
): CommentBody[] => [...comments, comment]

export const reconcileComment = (
  comments: readonly CommentBody[],
  optimisticId: string,
  saved: CommentBody
): CommentBody[] => {
  const next: CommentBody[] = []
  let reconciled = false
  for (const comment of comments) {
    if (comment.id === optimisticId || comment.id === saved.id) {
      if (!reconciled) {
        next.push(saved)
        reconciled = true
      }
      continue
    }
    next.push(comment)
  }
  if (!reconciled) {
    next.push(saved)
  }
  return next
}

export const removeComment = (
  comments: readonly CommentBody[],
  id: string
): CommentBody[] => comments.filter((comment) => comment.id !== id)

export const removeCommentsByAuthor = (
  comments: readonly CommentBody[],
  authorId: string
): CommentBody[] =>
  comments.filter(
    (comment) => comment.author.id !== authorId || isOptimisticComment(comment)
  )

export const commentDraftAfterFailure = (
  currentDraft: string,
  rejectedBody: string
): string => (currentDraft === "" ? rejectedBody : currentDraft)

export type CommentReadSignal = { aborted: boolean }

const commentsAborted = (): Error => {
  const error = new Error("The comments request was cancelled.")
  error.name = "AbortError"
  return error
}

type PendingComments = {
  count: number
  idle: Promise<void>
  resolveIdle: () => void
}

export type CommentWriteInput = {
  author: CommentAuthor
  body: string
  createdAt: string
  id: string
  cancelReads: () => Promise<void> | void
  updateComments: (
    update: (comments: readonly CommentBody[]) => CommentBody[]
  ) => void
  post: (body: string) => Promise<CommentBody | null>
  refresh: () => unknown
  canSend?: () => boolean
  isCurrent?: () => boolean
}

export type SendExpenseCommentInput = CommentWriteInput & {
  comments: ExpenseComments
  expenseId: string
}

/**
 * Owns the write window for one expense's comment list. Reads wait on one
 * shared idle promise while a write is pending, then see the reconciled or
 * rolled-back cache before starting their GET. Ownership checks keep a late
 * write or error from an old account out of the current cache and its feedback.
 */
export class ExpenseComments {
  readonly #pending = new Map<string, PendingComments>()
  #closed = false

  get closed(): boolean {
    return this.#closed
  }

  reset(): void {
    this.#closed = true
    for (const pending of this.#pending.values()) {
      pending.resolveIdle()
    }
    this.#pending.clear()
  }

  #begin(expenseId: string): void {
    const current = this.#pending.get(expenseId)
    if (current) {
      current.count += 1
      return
    }
    let resolveIdle: () => void = () => undefined
    const idle = new Promise<void>((resolve) => {
      resolveIdle = resolve
    })
    this.#pending.set(expenseId, { count: 1, idle, resolveIdle })
  }

  #end(expenseId: string): boolean {
    const current = this.#pending.get(expenseId)
    if (!current) {
      return false
    }
    current.count -= 1
    if (current.count > 0) {
      return false
    }
    this.#pending.delete(expenseId)
    current.resolveIdle()
    return true
  }

  async whenIdle(expenseId: string, signal?: CommentReadSignal): Promise<void> {
    if (signal?.aborted) {
      throw commentsAborted()
    }
    let current = this.#pending.get(expenseId)
    while (current) {
      await current.idle
      if (signal?.aborted) {
        throw commentsAborted()
      }
      current = this.#pending.get(expenseId)
    }
  }

  async send(expenseId: string, input: CommentWriteInput): Promise<void> {
    if (input.canSend !== undefined && !input.canSend()) {
      return
    }
    const assertCurrent = input.isCurrent ?? (() => true)
    const isCurrent = () => !this.#closed && assertCurrent()
    if (!isCurrent()) {
      return
    }
    const optimistic = optimisticComment({
      author: input.author,
      body: input.body,
      createdAt: input.createdAt,
      id: input.id,
    })
    this.#begin(expenseId)
    try {
      await input.cancelReads()
      if (!isCurrent()) {
        return
      }
      input.updateComments((comments) => appendComment(comments, optimistic))

      const saved = await input.post(input.body)
      if (!isCurrent()) {
        return
      }
      input.updateComments((comments) =>
        saved
          ? reconcileComment(comments, input.id, saved)
          : removeComment(comments, input.id)
      )
    } catch (error) {
      if (!isCurrent()) {
        return
      }
      input.updateComments((comments) => removeComment(comments, input.id))
      throw error
    } finally {
      const last = this.#end(expenseId)
      if (last && isCurrent()) {
        try {
          const refreshed = input.refresh()
          void Promise.resolve(refreshed).catch(() => undefined)
        } catch {
          // The settled write already updated the cache.
        }
      }
    }
  }
}

const commentsByOwner = new WeakMap<object, ExpenseComments>()

export const expenseCommentsFor = (owner: object): ExpenseComments => {
  const existing = commentsByOwner.get(owner)
  if (existing) {
    return existing
  }
  const comments = new ExpenseComments()
  commentsByOwner.set(owner, comments)
  return comments
}

export const resetExpenseComments = (owner: object): void => {
  const existing = commentsByOwner.get(owner)
  if (existing) {
    existing.reset()
    commentsByOwner.delete(owner)
  }
}

export const readCommentsWhenIdle = async <T>(
  comments: ExpenseComments,
  expenseId: string,
  signal: CommentReadSignal | undefined,
  read: () => Promise<T>
): Promise<T> => {
  await comments.whenIdle(expenseId, signal)
  if (signal?.aborted) {
    throw commentsAborted()
  }
  return read()
}

/**
 * Sends a comment through one authoritative cached list: show the optimistic
 * row only after active reads cancel, reconcile it with the POST result by id
 * before deferred reads are released, and roll back only that row if the POST
 * fails. Settlement refreshes once the write is the last pending one; a refresh
 * failure after a successful POST stays a refresh problem so the draft is not
 * sent twice.
 */
export const sendExpenseComment = (input: SendExpenseCommentInput) =>
  input.comments.send(input.expenseId, input)

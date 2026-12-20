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

export const optimisticCommentAuthor = (
  me: CommentAuthor | null | undefined,
  meId: string
): CommentAuthor => ({
  avatar_url: me?.avatar_url ?? "",
  email: me?.email ?? null,
  id: me?.id ?? meId,
  is_deleted: me?.is_deleted ?? false,
  is_placeholder: me?.is_placeholder ?? false,
  name: me?.name ?? "",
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

export const commentDraftAfterFailure = (
  currentDraft: string,
  rejectedBody: string
): string => (currentDraft === "" ? rejectedBody : currentDraft)

export type SendExpenseCommentInput = {
  author: CommentAuthor
  body: string
  createdAt: string
  id: string
  cancelReads: () => void
  updateComments: (
    update: (comments: readonly CommentBody[]) => CommentBody[]
  ) => void
  post: (body: string) => Promise<CommentBody | null>
  refresh: () => unknown
}

/**
 * Sends a comment through one authoritative cached list: show the optimistic
 * row immediately, reconcile it with the POST result by id before refreshing,
 * and roll back only that row if the POST fails. A refresh failure after a
 * successful POST stays a refresh problem so the draft is not sent twice.
 */
export const sendExpenseComment = async (
  input: SendExpenseCommentInput
): Promise<void> => {
  const optimistic = optimisticComment({
    author: input.author,
    body: input.body,
    createdAt: input.createdAt,
    id: input.id,
  })
  input.cancelReads()
  input.updateComments((comments) => appendComment(comments, optimistic))

  let saved: CommentBody | null
  try {
    saved = await input.post(input.body)
  } catch (error) {
    input.updateComments((comments) => removeComment(comments, input.id))
    throw error
  }

  input.updateComments((comments) =>
    saved
      ? reconcileComment(comments, input.id, saved)
      : removeComment(comments, input.id)
  )

  try {
    void Promise.resolve(input.refresh()).catch(() => undefined)
  } catch {
    // The comment is already reconciled in the cache.
  }
}

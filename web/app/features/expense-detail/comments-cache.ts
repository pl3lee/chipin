import {
  expenseCommentsFor,
  readCommentsWhenIdle,
  removeCommentsByAuthor,
  updateCommentListBody,
} from "@chipin/core/comments"
import type { CommentBody } from "@chipin/core/generated/model"
import type { QueryClient } from "@tanstack/react-query"

import {
  getGetV1ExpensesByExpenseIdCommentsQueryKey,
  getV1ExpensesByExpenseIdComments,
  type getV1ExpensesByExpenseIdCommentsResponse,
} from "~/generated/api/client"

export const commentsFor = (queryClient: QueryClient) =>
  expenseCommentsFor(queryClient)

export const commentsQueryFn =
  (
    queryClient: QueryClient,
    expenseId: string,
    read: (
      signal: AbortSignal
    ) => Promise<getV1ExpensesByExpenseIdCommentsResponse> = (signal) =>
      getV1ExpensesByExpenseIdComments(expenseId, { signal })
  ) =>
  ({ signal }: { signal: AbortSignal }) =>
    readCommentsWhenIdle(commentsFor(queryClient), expenseId, signal, () =>
      read(signal)
    )

const isCommentsQuery = (queryKey: readonly unknown[]): boolean =>
  typeof queryKey[0] === "string" && queryKey[0].endsWith("/comments")

export const pruneCommentsByAuthor = (
  queryClient: QueryClient,
  authorId: string
): void => {
  queryClient.setQueriesData<getV1ExpensesByExpenseIdCommentsResponse>(
    { predicate: (query) => isCommentsQuery(query.queryKey) },
    (current) => {
      if (current === undefined || current.status !== 200) {
        return current
      }
      return {
        ...current,
        data: updateCommentListBody(current.data, (comments) =>
          removeCommentsByAuthor(comments, authorId)
        ),
      }
    }
  )
}

export const updateCachedComments = (
  queryClient: QueryClient,
  expenseId: string,
  update: (comments: readonly CommentBody[]) => CommentBody[]
): void => {
  queryClient.setQueryData<getV1ExpensesByExpenseIdCommentsResponse>(
    getGetV1ExpensesByExpenseIdCommentsQueryKey(expenseId),
    (current) => {
      if (current === undefined || current.status !== 200) {
        return current
      }
      return {
        ...current,
        data: updateCommentListBody(current.data, update),
      }
    }
  )
}

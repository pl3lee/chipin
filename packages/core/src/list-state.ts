export type ListState = "empty" | "failed" | "loading" | "ready"

export type ListStateInput = {
  count: number
  hasData: boolean
  isError: boolean
  isPlaceholderData?: boolean
}

/** "loading" covers pending, paused and disabled first fetches: no data and no error yet. */
export function listState(input: ListStateInput): ListState {
  if (input.hasData && !input.isPlaceholderData) {
    return input.count > 0 ? "ready" : "empty"
  }
  if (input.isPlaceholderData && input.count > 0) {
    return "ready"
  }
  if (input.isError) {
    return "failed"
  }
  return "loading"
}

export type NextPageStateInput = {
  failedCursor: string | null
  isFetchNextPageError: boolean
  isFetchingNextPage: boolean
  nextCursor: string | null
  queryKey: readonly unknown[]
}

export type NextPageState = {
  blocked: boolean
  failed: boolean
  fetching: boolean
}

export const nextPageFailureKey = (
  queryKey: readonly unknown[],
  cursor: string | null
): string | null =>
  cursor === null ? null : JSON.stringify([queryKey, cursor])

export function nextPageState(input: NextPageStateInput): NextPageState {
  const blocked =
    input.failedCursor !== null &&
    input.failedCursor === nextPageFailureKey(input.queryKey, input.nextCursor)
  return {
    blocked,
    failed:
      (blocked || input.isFetchNextPageError) && !input.isFetchingNextPage,
    fetching: input.isFetchingNextPage,
  }
}

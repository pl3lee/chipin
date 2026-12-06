import type { QueryState } from "@tanstack/react-query"

export type SeedQueryState = Pick<QueryState, "isInvalidated" | "status">

/**
 * An editor seeds once and keeps it, so it may not read data a refetch is about
 * to replace: an invalidated query is stale and its observer refetches on
 * mount. Wait for that refetch, unless it failed and the cache is all there is.
 * https://tanstack.com/query/latest/docs/reference/QueryClient#queryclientinvalidatequeries
 */
export function seedReady(
  state: SeedQueryState | undefined,
  isFetching: boolean
): boolean {
  if (!state?.isInvalidated) {
    return true
  }
  return !isFetching && state.status === "error"
}

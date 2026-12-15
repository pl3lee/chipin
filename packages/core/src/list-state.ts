export type ListState = "empty" | "failed" | "loading" | "ready"

export type ListStateInput = {
  count: number
  hasData: boolean
  isError: boolean
}

/** "loading" covers pending, paused and disabled first fetches: no data and no error yet. */
export function listState(input: ListStateInput): ListState {
  if (input.hasData) {
    return input.count > 0 ? "ready" : "empty"
  }
  if (input.isError) {
    return "failed"
  }
  return "loading"
}

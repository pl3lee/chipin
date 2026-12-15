export type ListState = "empty" | "failed" | "loading" | "ready"

export type ListStateInput = {
  count: number
  hasData: boolean
  isError: boolean
  isLoading: boolean
  isPending: boolean
}

export function listState(input: ListStateInput): ListState {
  if (input.hasData) {
    return input.count > 0 ? "ready" : "empty"
  }
  if (input.isError) {
    return "failed"
  }
  return "loading"
}

export type LoadSection = "expenses" | "balances" | "totals"

export function sectionLoadError(section: LoadSection): {
  title: string
  body: string | null
} {
  switch (section) {
    case "balances":
      return {
        body: "Your balances are unchanged.",
        title: "Couldn't load balances.",
      }
    case "expenses":
      return { body: null, title: "Couldn't load expenses." }
    case "totals":
      return { body: null, title: "Couldn't load totals." }
  }
}

export type SectionState<T> =
  | { state: "loading" }
  | { retry: () => void; retrying: boolean; state: "failed" }
  | { data: T; state: "ready" }

export function sectionState<T>(input: {
  data: T | null | undefined
  error?: unknown
  isPending: boolean
  retry: () => void
  retrying: boolean
}): SectionState<T> {
  if (input.data !== null && input.data !== undefined) {
    return { data: input.data, state: "ready" }
  }
  if (input.isPending) {
    return { state: "loading" }
  }
  return { retry: input.retry, retrying: input.retrying, state: "failed" }
}

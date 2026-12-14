import { afterEach, describe, expect, it, vi } from "vitest"

import {
  clearExpenseHighlight,
  getExpenseHighlight,
  setExpenseHighlight,
  subscribeExpenseHighlight,
} from "./expense-highlight"

afterEach(() => {
  vi.useRealTimers()
  clearExpenseHighlight()
})

describe("expense highlight", () => {
  it("clears after five seconds and notifies subscribers", () => {
    vi.useFakeTimers()
    const seen: string[] = []
    const unsubscribe = subscribeExpenseHighlight(() => {
      seen.push(getExpenseHighlight()?.expenseId ?? "none")
    })
    setExpenseHighlight({ expenseId: "e-1", kind: "new" })
    vi.advanceTimersByTime(5000)
    unsubscribe()

    expect(getExpenseHighlight()).toBeNull()
    expect(seen).toEqual(["e-1", "none"])
  })
})

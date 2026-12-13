import { afterEach, describe, expect, it, vi } from "vitest"

import {
  clearExpenseHighlight,
  expenseHighlightFor,
  getExpenseHighlight,
  setExpenseHighlight,
  subscribeExpenseHighlight,
} from "./expense-highlight"

afterEach(() => {
  vi.useRealTimers()
  clearExpenseHighlight()
})

describe("expense highlight", () => {
  it("marks only the saved expense, with a New pill only for an add", () => {
    setExpenseHighlight({ expenseId: "e-1", kind: "new" })

    expect(expenseHighlightFor("e-1")).toBe("new")
    expect(expenseHighlightFor("e-2")).toBeNull()
  })

  it("marks an edit without the New pill", () => {
    setExpenseHighlight({ expenseId: "e-1", kind: "edit" })

    expect(expenseHighlightFor("e-1")).toBe("edit")
  })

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

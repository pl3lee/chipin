import { describe, expect, it } from "vitest"

import { expenseCategories, isExpenseCategory } from "./category"

describe("expenseCategories", () => {
  it("excludes payment and keeps every other category in order", () => {
    const categories = [
      { id: "dining", label: "Dining" },
      { id: "payment", label: "Payment" },
      { id: "general", label: "General" },
    ]
    expect(
      expenseCategories(categories).map((category) => category.id)
    ).toEqual(["dining", "general"])
    expect(isExpenseCategory("payment")).toBe(false)
    expect(isExpenseCategory("dining")).toBe(true)
  })
})

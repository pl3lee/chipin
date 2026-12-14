import { describe, expect, it } from "vitest"

import { exportUrl } from "./import-export"

describe("exportUrl", () => {
  it("adds the group filter when there is one", () => {
    expect(exportUrl()).toBe("/v1/export/expenses.csv")
    expect(exportUrl("g1")).toBe("/v1/export/expenses.csv?group_id=g1")
  })
})

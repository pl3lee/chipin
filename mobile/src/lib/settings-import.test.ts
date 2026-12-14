import { describe, expect, it } from "vitest"

import { CREATE_PLACEHOLDER, csvFileName } from "./settings-import"

describe("csvFileName", () => {
  it("reads the quoted filename from the disposition header", () => {
    expect(
      csvFileName('attachment; filename="chipin-all-2026-11-26.csv"', "x.csv")
    ).toBe("chipin-all-2026-11-26.csv")
    expect(csvFileName("attachment; filename=chipin.csv", "x.csv")).toBe(
      "chipin.csv"
    )
  })

  it("falls back and forces a csv extension", () => {
    expect(csvFileName(null, "chipin-export.csv")).toBe("chipin-export.csv")
    expect(csvFileName('attachment; filename="export"', "x.csv")).toBe(
      "export.csv"
    )
  })

  it("keeps the name inside the cache directory", () => {
    expect(csvFileName('attachment; filename="trip/2026.csv"', "x.csv")).toBe(
      "trip-2026.csv"
    )
  })
})

describe("CREATE_PLACEHOLDER", () => {
  it("is not a person id the API could accept", () => {
    expect(CREATE_PLACEHOLDER.startsWith("__")).toBe(true)
  })
})

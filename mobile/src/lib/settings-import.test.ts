import type { ImportPreviewBody } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import {
  CREATE_PLACEHOLDER,
  csvFileName,
  importMappingBody,
  importMappingIssue,
  importPreviewSummary,
  initialImportMapping,
} from "./settings-import"

const preview = (
  overrides: Partial<ImportPreviewBody> = {}
): ImportPreviewBody => ({
  currencies: ["USD"],
  payment_count: 2,
  sample_rows: [],
  people_columns: ["Ann", "Bob"],
  row_count: 12,
  suggested_mapping: [
    { column: "Ann", person_id: "p1" },
    { column: "Bob", person_id: null },
  ],
  ...overrides,
})

describe("initialImportMapping", () => {
  it("matches suggested people and defaults the rest to placeholders", () => {
    expect(initialImportMapping(preview())).toEqual([
      {
        column: "Ann",
        mode: "person",
        personId: "p1",
        placeholderName: "Ann",
      },
      {
        column: "Bob",
        mode: "placeholder",
        personId: "",
        placeholderName: "Bob",
      },
    ])
  })

  it("falls back to the people columns when the API has no suggestions", () => {
    expect(
      initialImportMapping(
        preview({ people_columns: ["Cleo"], suggested_mapping: [] })
      )
    ).toEqual([
      {
        column: "Cleo",
        mode: "placeholder",
        personId: "",
        placeholderName: "Cleo",
      },
    ])
  })
})

describe("importMappingBody", () => {
  it("turns drafts into the API mapping shape", () => {
    expect(
      importMappingBody([
        {
          column: "Ann",
          mode: "person",
          personId: "p1",
          placeholderName: "Ann",
        },
        {
          column: "Bob",
          mode: "placeholder",
          personId: "",
          placeholderName: "  Bobby  ",
        },
      ])
    ).toEqual([
      { column: "Ann", person_id: "p1" },
      { column: "Bob", create_placeholder_name: "Bobby" },
    ])
  })
})

describe("importMappingIssue", () => {
  it("reports a missing person or placeholder name", () => {
    expect(
      importMappingIssue([
        {
          column: "Ann",
          mode: "person",
          personId: "",
          placeholderName: "Ann",
        },
      ])
    ).toBe('Choose who "Ann" is.')
    expect(
      importMappingIssue([
        {
          column: "Bob",
          mode: "placeholder",
          personId: "",
          placeholderName: "   ",
        },
      ])
    ).toBe('Name the placeholder for "Bob".')
  })

  it("passes a complete mapping", () => {
    expect(
      importMappingIssue([
        {
          column: "Ann",
          mode: "person",
          personId: "p1",
          placeholderName: "Ann",
        },
      ])
    ).toBeNull()
  })
})

describe("importPreviewSummary", () => {
  it("counts rows, payments and currencies", () => {
    expect(importPreviewSummary(preview())).toBe("12 rows · 2 payments · USD")
    expect(
      importPreviewSummary(
        preview({ currencies: [], payment_count: 0, row_count: 1 })
      )
    ).toBe("1 row")
  })
})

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

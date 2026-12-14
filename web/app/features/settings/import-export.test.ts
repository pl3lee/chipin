import { describe, expect, it } from "vitest"

import {
  exportUrl,
  type ImportPreview,
  initialMapping,
  mappingBody,
  mappingIssue,
  previewSummary,
} from "./import-export"

const preview = (overrides: Partial<ImportPreview> = {}): ImportPreview => ({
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

describe("initialMapping", () => {
  it("matches suggested people and defaults the rest to placeholders", () => {
    expect(initialMapping(preview())).toEqual([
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
      initialMapping(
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

describe("mappingBody", () => {
  it("turns drafts into the API mapping shape", () => {
    expect(
      mappingBody([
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

describe("mappingIssue", () => {
  it("reports a missing person or placeholder name", () => {
    expect(
      mappingIssue([
        {
          column: "Ann",
          mode: "person",
          personId: "",
          placeholderName: "Ann",
        },
      ])
    ).toBe('Choose who "Ann" is.')
    expect(
      mappingIssue([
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
      mappingIssue([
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

describe("previewSummary", () => {
  it("counts rows, payments and currencies", () => {
    expect(previewSummary(preview())).toBe("12 rows · 2 payments · USD")
    expect(
      previewSummary(
        preview({
          currencies: [],
          payment_count: 1,
          row_count: 1,
        })
      )
    ).toBe("1 row · 1 payment")
  })
})

describe("exportUrl", () => {
  it("adds the group filter when there is one", () => {
    expect(exportUrl()).toBe("/v1/export/expenses.csv")
    expect(exportUrl("g1")).toBe("/v1/export/expenses.csv?group_id=g1")
  })
})

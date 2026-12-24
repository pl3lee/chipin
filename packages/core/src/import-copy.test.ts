import { describe, expect, it } from "vitest"

import {
  importApiError,
  importButtonLabel,
  importErrorParts,
  importedLabel,
  importMappingBody,
  importMappingIssue,
  importMappingSummary,
  importMappingTarget,
  importPayerLabel,
  importPreviewRows,
  initialImportMapping,
} from "./import-copy"

describe("importButtonLabel", () => {
  it("names expenses and payments", () => {
    expect(importButtonLabel(24, 2)).toBe("Import 22 expenses and 2 payments")
    expect(importButtonLabel(1, 0)).toBe("Import 1 expense")
    expect(importButtonLabel(3, 1)).toBe("Import 2 expenses and 1 payment")
    expect(importButtonLabel(2, 2)).toBe("Import 0 expenses and 2 payments")
  })
})

describe("importedLabel", () => {
  it("names expenses and payments", () => {
    expect(importedLabel(24, 2)).toBe("Imported 22 expenses and 2 payments")
    expect(importedLabel(1, 0)).toBe("Imported 1 expense")
    expect(importedLabel(3, 1)).toBe("Imported 2 expenses and 1 payment")
  })
})

describe("importErrorParts", () => {
  it("reads the headline and recovery the API sent", () => {
    expect(
      importErrorParts(
        {
          detail: "Row 14: amount is missing.",
          recovery: "Fix the file and choose it again. Nothing was imported.",
        },
        "fallback"
      )
    ).toEqual({
      headline: "Row 14: amount is missing.",
      recovery: "Fix the file and choose it again. Nothing was imported.",
    })
  })

  it("keeps a quoted period in the headline", () => {
    expect(
      importErrorParts(
        {
          detail:
            'column "Dr. Smith" maps to a person who deleted their account.',
          recovery: "",
        },
        "fallback"
      ).headline
    ).toBe('column "Dr. Smith" maps to a person who deleted their account.')
  })

  it("falls back when the body has no detail", () => {
    expect(importErrorParts(null, "Could not read that file.")).toEqual({
      headline: "Could not read that file.",
      recovery: "",
    })
  })
})

describe("importPayerLabel", () => {
  const drafts = [
    {
      column: "You",
      mode: "person" as const,
      personId: "me",
      placeholderName: "You",
    },
    {
      column: "Sam R.",
      mode: "person" as const,
      personId: "sam",
      placeholderName: "Sam R.",
    },
    {
      column: "New Neighbor",
      mode: "placeholder" as const,
      personId: "",
      placeholderName: "New Neighbor",
    },
  ]
  const memberName = (id: string) => (id === "sam" ? "Sam Rivera" : null)

  it("resolves you, a member and a placeholder from the mapping", () => {
    expect(importPayerLabel(["You"], drafts, memberName, "me")).toBe("you")
    expect(importPayerLabel(["Sam R."], drafts, memberName, "me")).toBe(
      "Sam Rivera"
    )
    expect(importPayerLabel(["New Neighbor"], drafts, memberName, "me")).toBe(
      "New Neighbor"
    )
  })

  it("falls back to the CSV name without a draft or member", () => {
    expect(importPayerLabel(["Unknown"], drafts, memberName, "me")).toBe(
      "Unknown"
    )
    expect(importPayerLabel(["You"], drafts, memberName, "")).toBe("You")
  })
})

describe("importPreviewRows", () => {
  const now = new Date(2026, 11, 14)

  it("formats the short date, payer line and amount, and counts the rest", () => {
    const view = importPreviewRows(
      {
        row_count: 4,
        sample_rows: [
          {
            date: "2026-12-01",
            description: "Rent",
            cost: "2400.00",
            currency: "USD",
            paid_by_columns: ["You"],
          },
          {
            date: "2026-12-02",
            description: "Dinner",
            cost: "60.00",
            currency: "EUR",
            paid_by_columns: ["Sam R."],
          },
        ],
      },
      (columns) => columns.join(", "),
      now
    )
    expect(view.rows).toEqual([
      {
        amount: "$2,400.00",
        date: "Dec 1",
        description: "Rent",
        paidBy: "You",
      },
      {
        amount: "€60.00",
        date: "Dec 2",
        description: "Dinner",
        paidBy: "Sam R.",
      },
    ])
    expect(view.more).toBe("+ 2 more")
  })

  it("formats a cost with a leading plus", () => {
    const view = importPreviewRows(
      {
        row_count: 1,
        sample_rows: [
          {
            date: "2026-12-01",
            description: "Rent",
            cost: "+60.00",
            currency: "USD",
            paid_by_columns: [],
          },
        ],
      },
      () => "",
      now
    )
    expect(view.rows[0]?.amount).toBe("$60.00")
  })

  it("falls back to the raw amount when parsing fails", () => {
    const view = importPreviewRows(
      {
        row_count: 1,
        sample_rows: [
          {
            date: "soon",
            description: "X",
            cost: "sixty",
            currency: "USD",
            paid_by_columns: [],
          },
        ],
      },
      () => "",
      now
    )
    expect(view.rows[0]).toEqual({
      amount: "sixty USD",
      date: "soon",
      description: "X",
      paidBy: "",
    })
    expect(view.more).toBeNull()
  })
})

describe("initialImportMapping", () => {
  it("matches suggested people and defaults the rest to placeholders", () => {
    expect(
      initialImportMapping({
        people_columns: ["Ann", "Bob"],
        suggested_mapping: [
          { column: "Ann", person_id: "p1" },
          { column: "Bob", person_id: null },
        ],
      })
    ).toEqual([
      { column: "Ann", mode: "person", personId: "p1", placeholderName: "Ann" },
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
      initialImportMapping({ people_columns: ["Cleo"], suggested_mapping: [] })
    ).toEqual([
      {
        column: "Cleo",
        mode: "placeholder",
        personId: "",
        placeholderName: "Cleo",
      },
    ])
    expect(initialImportMapping({})).toEqual([])
  })
})

describe("importMappingIssue and importMappingBody", () => {
  it("reports a missing person or placeholder name", () => {
    expect(
      importMappingIssue([
        { column: "Ann", mode: "person", personId: "", placeholderName: "Ann" },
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
    expect(
      importMappingIssue([
        {
          column: "Bob",
          mode: "placeholder",
          personId: "",
          placeholderName: "Bobby",
        },
      ])
    ).toBeNull()
  })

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

describe("importMappingTarget", () => {
  const memberName = (id: string) => (id === "sam" ? "Sam Rivera" : null)

  it("reads new placeholder, you, a member name, or choose a member", () => {
    expect(
      importMappingTarget(
        {
          column: "X",
          mode: "placeholder",
          personId: "",
          placeholderName: "X",
        },
        memberName,
        "me"
      )
    ).toBe("new placeholder")
    expect(
      importMappingTarget(
        { column: "X", mode: "person", personId: "me", placeholderName: "X" },
        memberName,
        "me"
      )
    ).toBe("you")
    expect(
      importMappingTarget(
        { column: "X", mode: "person", personId: "sam", placeholderName: "X" },
        memberName,
        "me"
      )
    ).toBe("Sam Rivera")
    expect(
      importMappingTarget(
        { column: "X", mode: "person", personId: "gone", placeholderName: "X" },
        memberName,
        "me"
      )
    ).toBe("Choose a member")
  })
})

describe("importApiError", () => {
  it.each([
    ["Fix the file and choose it again. Nothing was imported.", "file"],
    ["Review the mapping and try again. Nothing was imported.", "mapping"],
    ["Please correct the import.", "file-or-mapping"],
  ])("separates the API recovery %j from the correction", (recovery, correction) => {
    const data = {
      detail: "Import rejected.",
      key: "invalid_request",
      recovery,
    }
    expect(importApiError(422, data, "Fallback")).toEqual({
      correction,
      display: { headline: data.detail, recovery },
    })
  })

  it("requires a changed submission for a 422 without a recovery field", () => {
    expect(importApiError(422, null, "Fallback")).toEqual({
      correction: "file-or-mapping",
      display: {
        headline: "Fallback",
        recovery: "Choose a corrected CSV or change the people mapping.",
      },
    })
  })

  it("offers file recovery for a preview 422 without recovery copy", () => {
    expect(
      importApiError(422, { recovery: " " }, "Bad preview", "preview")
    ).toEqual({
      correction: "file-or-mapping",
      display: { headline: "Bad preview", recovery: "Choose a corrected CSV." },
    })
  })

  it.each([503, undefined])("leaves status %s retryable", (status) => {
    expect(importApiError(status, null, "Try again.")).toEqual({
      correction: null,
      display: { headline: "Try again.", recovery: "" },
    })
  })
})

describe("importMappingSummary", () => {
  it("counts only complete mappings in their current mode", () => {
    expect(
      importMappingSummary([
        { column: "Sam", mode: "person", personId: "sam", placeholderName: "" },
        {
          column: "Alex",
          mode: "placeholder",
          personId: "old",
          placeholderName: " Alex ",
        },
        {
          column: "Pat",
          mode: "person",
          personId: " ",
          placeholderName: "Pat",
        },
        {
          column: "Jo",
          mode: "placeholder",
          personId: "old",
          placeholderName: " ",
        },
      ])
    ).toBe("1 existing match · 1 new placeholder")
  })

  it("uses the plural copy for zero and multiple mappings", () => {
    expect(importMappingSummary([])).toBe(
      "0 existing matches · 0 new placeholders"
    )
    expect(
      importMappingSummary([
        { column: "Sam", mode: "person", personId: "sam", placeholderName: "" },
        {
          column: "Alex",
          mode: "person",
          personId: "alex",
          placeholderName: "",
        },
      ])
    ).toBe("2 existing matches · 0 new placeholders")
  })
})

import { describe, expect, it } from "vitest"

import {
  importButtonLabel,
  importedLabel,
  splitImportError,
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

describe("splitImportError", () => {
  it("splits the row error from the API sentence", () => {
    expect(
      splitImportError(
        "line 14: amount is missing. Fix the file and choose it again. Nothing was imported."
      )
    ).toEqual({
      title: "line 14: amount is missing.",
      body: "Fix the file and choose it again. Nothing was imported.",
    })
  })

  it("keeps a single sentence whole", () => {
    expect(splitImportError("Choose who it is.")).toEqual({
      title: "Choose who it is.",
      body: "",
    })
  })
})

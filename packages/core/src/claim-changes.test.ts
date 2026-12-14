import { describe, expect, it } from "vitest"

import { myClaimChanges } from "./claim-changes"

const item = (id: string, personIds: readonly string[] = []) => ({
  id,
  person_ids: personIds,
})

const pasta = item("pasta")
const wine = item("wine")
const salad = item("salad", ["me"])
const items = [pasta, wine, salad]

describe("myClaimChanges", () => {
  it("writes only toggled lines whose intended state differs", () => {
    expect(myClaimChanges(items, ["pasta", "salad"], ["pasta"], "me")).toEqual([
      { claimed: true, item: pasta },
    ])
    expect(myClaimChanges(items, [], ["salad"], "me")).toEqual([
      { claimed: false, item: salad },
    ])
  })

  it("never writes an untouched line, even when its confirmed state moved", () => {
    const movedWine = item("wine", ["me"])
    expect(
      myClaimChanges([pasta, movedWine, salad], ["pasta"], ["pasta"], "me")
    ).toEqual([{ claimed: true, item: pasta }])
  })

  it("skips toggled lines that already landed on retry", () => {
    const landedPasta = item("pasta", ["me"])
    expect(
      myClaimChanges(
        [landedPasta, wine, salad],
        ["pasta", "wine"],
        ["pasta", "wine"],
        "me"
      )
    ).toEqual([{ claimed: true, item: wine }])
  })

  it("writes nothing when a toggle was undone before saving", () => {
    expect(myClaimChanges(items, [], ["pasta"], "me")).toEqual([])
  })
})

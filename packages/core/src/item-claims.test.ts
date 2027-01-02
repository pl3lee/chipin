import { describe, expect, it } from "vitest"

import type { Expense } from "./generated/model"
import {
  claimPrompt,
  finishClaim,
  noClaimSaves,
  startClaim,
  withItemClaim,
  withPendingClaims,
} from "./item-claims"

const person = {
  avatar_url: "",
  email: null,
  id: "alex",
  is_deleted: false,
  is_placeholder: false,
  name: "Alex Chen",
}

const receipt = (
  lines: Readonly<Record<string, string[]>>,
  overrides: Partial<Expense> = {}
): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: "2026-11-20T18:30:00Z",
  created_by: person,
  currency: "USD",
  date: "2026-11-20",
  deleted_at: null,
  description: "Dinner",
  extras_minor: 0,
  group_id: "group",
  group_name: "Trip",
  id: "expense",
  items: Object.entries(lines).map(([id, people]) => ({
    amount_minor: 1000,
    id,
    name: id,
    person_ids: people,
  })),
  kind: "expense",
  let_people_claim_items: true,
  my_effect_minor: 0,
  needs_item_claim_confirmation: true,
  notes: "",
  payers: [],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares: [],
  split_method: "itemized",
  total_minor: 2000,
  updated_at: "2026-11-20T18:30:00Z",
  updated_by: person,
  ...overrides,
})

const peopleByLine = (expense: Expense) =>
  (expense.items ?? []).map((item) => item.person_ids)

const claimPasta = { claim: true, itemId: "pasta", personId: "me" }

describe("withItemClaim", () => {
  it("ends my reminder when I claim and brings it back when I unclaim", () => {
    const open = receipt({ pasta: [], wine: [] })
    const claimed = withItemClaim(open, claimPasta, "me")

    expect(peopleByLine(claimed)).toEqual([["me"], []])
    expect(claimed.needs_item_claim_confirmation).toBe(false)
    expect(
      withItemClaim(claimed, { ...claimPasta, claim: false }, "me")
    ).toEqual(open)
  })

  it("keeps my reminder when I claim for someone else", () => {
    const claimed = withItemClaim(
      receipt({ pasta: [], wine: [] }),
      { ...claimPasta, personId: "alex" },
      "me"
    )

    expect(peopleByLine(claimed)).toEqual([["alex"], []])
    expect(claimed.needs_item_claim_confirmation).toBe(true)
  })

  it("does not say I declined when a claimed bill gets an open line again", () => {
    const allClaimed = receipt(
      { pasta: ["alex"], wine: ["alex"] },
      { needs_item_claim_confirmation: false }
    )
    const reopened = withItemClaim(
      allClaimed,
      { claim: false, itemId: "pasta", personId: "alex" },
      "me"
    )

    expect(claimPrompt(reopened, "me")).toEqual({
      action: "None of these are mine",
    })
  })
})

describe("claim saves", () => {
  const claimWine = { ...claimPasta, itemId: "wine" }

  it("shows unsaved claims over whatever the server last confirmed", () => {
    const saves = startClaim(startClaim(noClaimSaves, claimPasta), claimWine)
    const refreshed = receipt({ pasta: [], wine: ["alex"] })

    expect(peopleByLine(withPendingClaims(refreshed, saves, "me"))).toEqual([
      ["me"],
      ["alex", "me"],
    ])
  })

  it("keeps my earlier answer when a claim fails", () => {
    const declined = receipt(
      { pasta: [], wine: [] },
      { needs_item_claim_confirmation: false }
    )
    const failed = finishClaim(
      startClaim(noClaimSaves, claimPasta),
      claimPasta,
      { itemId: "pasta", message: "Offline" }
    )

    expect(withPendingClaims(declined, failed, "me")).toEqual(declined)
  })

  it("keeps a failure through later saves until that line is retried", () => {
    const failure = { itemId: "pasta", message: "Offline" }
    const both = startClaim(startClaim(noClaimSaves, claimPasta), claimWine)
    const pastaFailed = finishClaim(both, claimPasta, failure)

    expect(finishClaim(pastaFailed, claimWine)).toEqual({
      failures: [failure],
      pending: [],
      saved: false,
    })
    const retried = finishClaim(startClaim(pastaFailed, claimPasta), claimPasta)
    expect(finishClaim(retried, claimWine)).toEqual({
      ...noClaimSaves,
      saved: true,
    })
  })
})

describe("claimPrompt", () => {
  it.each([
    [
      "asks while I have nothing",
      receipt({ pasta: [], wine: ["alex"] }),
      { action: "None of these are mine" },
    ],
    [
      "asks about the rest when someone gave me a line",
      receipt({ pasta: [], wine: ["me"] }),
      { action: "Nothing else is mine" },
    ],
    [
      "says I declined",
      receipt({ pasta: [] }, { needs_item_claim_confirmation: false }),
      "declined",
    ],
    [
      "is quiet once I claimed",
      receipt(
        { pasta: [], wine: ["me"] },
        { needs_item_claim_confirmation: false }
      ),
      null,
    ],
    ["is quiet when every line is claimed", receipt({ pasta: ["alex"] }), null],
    [
      "is quiet when the expense does not collect claims",
      receipt({ pasta: [] }, { let_people_claim_items: false }),
      null,
    ],
  ])("%s", (_name, expense, want) => {
    expect(claimPrompt(expense, "me")).toEqual(want)
  })
})

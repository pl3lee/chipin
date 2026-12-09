import { describe, expect, it } from "vitest"

import type { Expense, Item, Person } from "~/generated/api/model"

import {
  claimPillLabel,
  isClaimChecklist,
  myShareMinor,
  unclaimedCount,
  unclaimedSummary,
} from "./item-claims"

const meId = "01a2170c-a600-7820-9233-aa834afaa0f4"
const samId = "01a21730-18ca-7bbb-8b16-a1190458f744"
const alexId = "01a21730-18d4-734b-8fca-85465a87396b"

const person = (id: string, name: string, placeholder = false): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: placeholder,
  name,
})

const me = person(meId, "Dev User")
const sam = person(samId, "Sam Rivera")
const grandma = person(alexId, "Grandma", true)

const line = (
  id: string,
  name: string,
  amountMinor: number,
  people: string[]
): Item => ({
  amount_minor: amountMinor,
  id,
  name,
  person_ids: people,
})

const itemized = (overrides: Partial<Expense> = {}): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: "2026-11-20T18:00:00.000Z",
  created_by: sam,
  currency: "USD",
  date: "2026-11-20",
  deleted_at: null,
  description: "Dinner at Lupa",
  extras_minor: 560,
  group_id: "g1",
  group_name: "Lisbon trip",
  id: "e1",
  items: [
    line("i1", "Pasta", 2400, [meId]),
    line("i2", "Risotto", 2000, []),
    line("i3", "Wine", 1200, []),
  ],
  kind: "expense",
  my_effect_minor: 0,
  notes: "",
  payers: [{ paid_minor: 6160, person: sam }],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "none",
  shares: [
    { owed_minor: 2640, person: me, value: "" },
    { owed_minor: 3520, person: sam, value: "" },
  ],
  split_method: "itemized",
  total_minor: 6160,
  updated_at: "2026-11-20T18:00:00.000Z",
  updated_by: sam,
  ...overrides,
})

describe("isClaimChecklist", () => {
  it("reads the checklist only for an itemized expense in a group", () => {
    const cases: { expense: Expense; want: boolean; why: string }[] = [
      { expense: itemized(), want: true, why: "itemized group expense" },
      {
        expense: itemized({ group_id: null }),
        want: false,
        why: "a direct expense never has unclaimed lines",
      },
      {
        expense: itemized({ split_method: "equal" }),
        want: false,
        why: "only an itemized expense has lines",
      },
      { expense: itemized({ items: [] }), want: false, why: "no lines" },
      { expense: itemized({ kind: "payment" }), want: false, why: "payment" },
    ]

    for (const { expense, want, why } of cases) {
      expect(isClaimChecklist(expense), why).toBe(want)
    }
  })
})

describe("unclaimedCount", () => {
  it("counts the lines with nobody on them", () => {
    const cases: { expense: Expense; want: number; why: string }[] = [
      { expense: itemized(), want: 2, why: "two open lines" },
      {
        expense: itemized({
          items: [
            line("i1", "Pasta", 2400, [meId]),
            line("i2", "Wine", 1200, [alexId]),
          ],
        }),
        want: 0,
        why: "every line is claimed",
      },
      {
        expense: itemized({
          items: [
            line("i1", "Pasta", 2400, [meId, alexId]),
            line("i2", "Wine", 1200, []),
          ],
        }),
        want: 1,
        why: "a line shared by two people counts once",
      },
      {
        expense: itemized({
          group_id: null,
          items: [line("i1", "Pasta", 2400, [])],
        }),
        want: 0,
        why: "a direct expense has no checklist",
      },
    ]

    for (const { expense, want, why } of cases) {
      expect(unclaimedCount(expense), why).toBe(want)
    }
  })

  it("names the count on the row's pill", () => {
    expect(claimPillLabel(3)).toBe("3 to claim")
    expect(claimPillLabel(1)).toBe("1 to claim")
  })
})

describe("unclaimedSummary", () => {
  it("names the payer the open lines fall on", () => {
    const cases: {
      expense: Expense
      want: string | null
      why: string
    }[] = [
      {
        expense: itemized(),
        want: "2 of 3 lines unclaimed · they count toward Sam Rivera until claimed",
        why: "one payer who is not me",
      },
      {
        expense: itemized({ payers: [{ paid_minor: 6160, person: me }] }),
        want: "2 of 3 lines unclaimed · they count toward you until claimed",
        why: "I paid",
      },
      {
        expense: itemized({
          payers: [
            { paid_minor: 3000, person: me },
            { paid_minor: 3160, person: sam },
          ],
        }),
        want: "2 of 3 lines unclaimed · they count toward the payers until claimed",
        why: "several payers",
      },
      {
        expense: itemized({ items: [line("i1", "Pasta", 2400, [meId])] }),
        want: "All 1 line claimed",
        why: "nothing is open",
      },
      {
        expense: itemized({
          items: [
            line("i1", "Pasta", 2400, [meId]),
            line("i2", "Risotto", 2000, [meId]),
          ],
        }),
        want: "All 2 lines claimed",
        why: "nothing is open on a two line bill",
      },
      {
        expense: itemized({
          items: [
            line("i1", "Pasta", 2400, [meId]),
            line("i2", "Wine", 1200, []),
          ],
        }),
        want: "1 of 2 lines unclaimed · they count toward Sam Rivera until claimed",
        why: "one line of two",
      },
      {
        expense: itemized({ group_id: null }),
        want: null,
        why: "a direct expense has no checklist",
      },
    ]

    for (const { expense, want, why } of cases) {
      expect(unclaimedSummary(expense, meId), why).toBe(want)
    }
  })

  it("uses the singular for a one line bill", () => {
    const expense = itemized({ items: [line("i1", "Pasta", 2400, [])] })
    expect(unclaimedSummary(expense, meId)).toBe(
      "1 of 1 line unclaimed · they count toward Sam Rivera until claimed"
    )
  })
})

describe("myShareMinor", () => {
  it("sums the shares that name me", () => {
    expect(myShareMinor(itemized(), meId)).toBe(2640)
    expect(myShareMinor(itemized(), samId)).toBe(3520)
    expect(myShareMinor(itemized({ shares: null }), meId)).toBe(0)
    expect(myShareMinor(itemized(), grandma.id)).toBe(0)
  })
})

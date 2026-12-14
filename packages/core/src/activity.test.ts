import { describe, expect, it } from "vitest"

import {
  activityAmountLabel,
  activityTarget,
  collectNewActivityIds,
  describeActivity,
  partitionNewActivities,
} from "./activity"
import type { ActivityBody, Person } from "./generated/model"

const meId = "01a2170c-a600-7820-9233-aa834afaa0f4"
const samId = "01a21730-18ca-7bbb-8b16-a1190458f744"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const me = person(meId, "Dev User")
const sam = person(samId, "Sam Rivera")
const grandma = person("01a21730-18d4-734b-8fca-85465a87396b", "Grandma")

const activity = (
  kind: string,
  overrides: Partial<ActivityBody> = {}
): ActivityBody => ({
  actor: sam,
  created_at: "2026-11-26T15:30:00.000Z",
  expense_id: null,
  group_id: null,
  group_name: "",
  id: "a1",
  kind,
  my_effect_minor: 0,
  payload: {},
  read: false,
  via_agent: false,
  ...overrides,
})

const sentence = (value: ActivityBody, context?: "expenseHistory") =>
  describeActivity(value, meId, context)
    .map((segment) => segment.text)
    .join("")

const trip = {
  group_id: "g1",
  group_name: "Lisbon trip",
}

describe("describeActivity", () => {
  it("says who added which expense where", () => {
    const value = activity("expense_created", {
      ...trip,
      payload: { expense_description: "Groceries" },
    })

    expect(sentence(value)).toBe("Sam Rivera added Groceries in Lisbon trip")
    expect(
      describeActivity(value, meId)
        .filter((segment) => segment.emphasis)
        .map((segment) => segment.text)
    ).toEqual(["Sam Rivera", "Groceries", "Lisbon trip"])
  })

  it("lists the changed fields of an edit", () => {
    expect(
      sentence(
        activity("expense_updated", {
          ...trip,
          payload: {
            changed_fields: ["total", "date"],
            expense_description: "Groceries",
          },
        })
      )
    ).toBe("Sam Rivera updated Groceries in Lisbon trip (total, date)")
  })

  it("leaves the fields out of an edit with none changed", () => {
    expect(
      sentence(
        activity("expense_updated", {
          ...trip,
          payload: {
            changed_fields: [],
            expense_description: "Groceries",
          },
        })
      )
    ).toBe("Sam Rivera updated Groceries in Lisbon trip")
  })

  it("covers deleted and restored expenses", () => {
    const payload = { expense_description: "Groceries" }
    expect(sentence(activity("expense_deleted", { ...trip, payload }))).toBe(
      "Sam Rivera deleted Groceries in Lisbon trip"
    )
    expect(sentence(activity("expense_restored", { ...trip, payload }))).toBe(
      "Sam Rivera restored Groceries in Lisbon trip"
    )
  })

  it("quotes a comment on the expense with curly quotes", () => {
    expect(
      sentence(
        activity("comment_added", {
          ...trip,
          payload: {
            comment_body: "I paid the tip",
            expense_description: "Dinner",
          },
        })
      )
    ).toBe(
      "Sam Rivera commented on Dinner: \u201cI paid the tip\u201d in Lisbon trip"
    )
  })

  it("truncates long comments", () => {
    const body = "a".repeat(120)
    const text = sentence(
      activity("comment_added", { payload: { comment_body: body } })
    )

    expect(text).toContain("\u2026")
    expect(text).not.toContain(body)
  })

  it("leaves the amount out of a payment sentence", () => {
    const payload = { currency: "USD", total_minor: 4210 }
    expect(sentence(activity("payment_recorded", { ...trip, payload }))).toBe(
      "Sam Rivera recorded a payment in Lisbon trip"
    )
    expect(sentence(activity("payment_updated", { ...trip, payload }))).toBe(
      "Sam Rivera updated a payment in Lisbon trip"
    )
  })

  it("treats an empty payment currency as missing", () => {
    expect(
      sentence(
        activity("payment_recorded", {
          ...trip,
          payload: { currency: "", total_minor: 4210 },
        })
      )
    ).toBe("Sam Rivera recorded a payment in Lisbon trip")
  })

  it("says which group was converted into which currency", () => {
    const payload = { currency: "CAD", total_minor: 186400 }
    expect(sentence(activity("currency_converted", { ...trip, payload }))).toBe(
      "Sam Rivera converted Lisbon trip balances to CAD"
    )
    expect(
      describeActivity(
        activity("currency_converted", { ...trip, payload }),
        meId
      )
        .filter((segment) => segment.emphasis)
        .map((segment) => segment.text)
    ).toEqual(["Sam Rivera", "Lisbon trip", "CAD"])
  })

  it("names the direct balance for a direct conversion", () => {
    const value = activity("currency_converted", {
      payload: { currency: "CAD" },
    })
    expect(sentence(value)).toBe(
      "Sam Rivera converted the direct balance to CAD"
    )
    expect(
      describeActivity(value, meId)
        .filter((segment) => segment.emphasis)
        .map((segment) => segment.text)
    ).toEqual(["Sam Rivera", "the direct balance", "CAD"])
  })

  it("reads an undone and a restored conversion", () => {
    const payload = { currency: "CAD" }
    expect(sentence(activity("conversion_deleted", { ...trip, payload }))).toBe(
      "Sam Rivera undid the conversion of Lisbon trip balances to CAD"
    )
    expect(
      sentence(activity("conversion_restored", { ...trip, payload }))
    ).toBe("Sam Rivera restored the conversion of Lisbon trip balances to CAD")
    expect(
      sentence(activity("conversion_deleted", { payload: { currency: "CAD" } }))
    ).toBe("Sam Rivera undid the conversion of the direct balance to CAD")
  })

  it("names the group when a payment has no amount", () => {
    expect(
      sentence(
        activity("payment_recorded", {
          ...trip,
          payload: { currency: "USD" },
        })
      )
    ).toBe("Sam Rivera recorded a payment in Lisbon trip")
  })

  it("names the group when a payment update has no amount", () => {
    expect(
      sentence(
        activity("payment_updated", {
          ...trip,
          payload: { currency: "USD" },
        })
      )
    ).toBe("Sam Rivera updated a payment in Lisbon trip")
  })

  it("covers group creation and edits", () => {
    expect(sentence(activity("group_created", trip))).toBe(
      "Sam Rivera created Lisbon trip"
    )
    expect(sentence(activity("group_updated", trip))).toBe(
      "Sam Rivera updated Lisbon trip"
    )
  })

  it("covers member changes", () => {
    const payload = { subject_person: grandma }
    expect(sentence(activity("member_added", { ...trip, payload }))).toBe(
      "Sam Rivera added Grandma to Lisbon trip"
    )
    expect(sentence(activity("member_removed", { ...trip, payload }))).toBe(
      "Sam Rivera removed Grandma from Lisbon trip"
    )
    expect(
      sentence(
        activity("member_joined", {
          ...trip,
          actor: grandma,
          payload,
        })
      )
    ).toBe("Grandma joined Lisbon trip")
  })

  it("covers a placeholder claim on both sides", () => {
    const value = activity("placeholder_claimed", {
      ...trip,
      payload: { subject_person: grandma },
    })

    expect(sentence(value)).toBe("Grandma claimed their place in Lisbon trip")
    expect(sentence({ ...value, actor: me })).toBe(
      "You claimed your place in Lisbon trip"
    )
  })

  it("names the line someone claimed, and who they claimed it for", () => {
    const payload = {
      currency: "USD",
      expense_description: "Dinner at Lupa",
      item_name: "Pasta",
      total_minor: 2400,
    }
    const claimed = activity("item_claimed", { ...trip, payload })

    expect(sentence(claimed)).toBe("Sam Rivera claimed Pasta on Dinner at Lupa")
    expect(
      sentence({
        ...claimed,
        payload: { ...payload, subject_person: grandma },
      })
    ).toBe("Sam Rivera claimed Pasta for Grandma on Dinner at Lupa")
    expect(
      sentence({
        ...claimed,
        payload: { ...payload, subject_person: sam },
      })
    ).toBe("Sam Rivera claimed Pasta on Dinner at Lupa")
    expect(
      sentence({
        ...claimed,
        payload: { ...payload, subject_person: me },
      })
    ).toBe("Sam Rivera claimed Pasta for you on Dinner at Lupa")
    expect(
      sentence({
        ...claimed,
        actor: me,
        payload: { ...payload, subject_person: me },
      })
    ).toBe("You claimed Pasta on Dinner at Lupa")
    expect(
      sentence(
        activity("item_unclaimed", {
          ...trip,
          payload: { ...payload, subject_person: grandma },
        })
      )
    ).toBe("Sam Rivera unclaimed Pasta for Grandma on Dinner at Lupa")
  })

  it("calls a claim with no item name a line", () => {
    expect(
      sentence(
        activity("item_claimed", {
          ...trip,
          payload: { expense_description: "Dinner at Lupa" },
        })
      )
    ).toBe("Sam Rivera claimed a line on Dinner at Lupa")
  })

  it("emphasises the person and the line of a claim", () => {
    const value = activity("item_claimed", {
      ...trip,
      payload: {
        expense_description: "Dinner at Lupa",
        item_name: "Pasta",
        subject_person: grandma,
      },
    })

    expect(
      describeActivity(value, meId)
        .filter((segment) => segment.emphasis)
        .map((segment) => segment.text)
    ).toEqual(["Sam Rivera", "Pasta", "Grandma", "Dinner at Lupa"])
  })

  it("leaves the expense out of its own history", () => {
    const value = activity("item_claimed", {
      ...trip,
      payload: {
        expense_description: "Dinner at Lupa",
        item_name: "Pasta",
        subject_person: grandma,
      },
    })

    expect(sentence(value, "expenseHistory")).toBe(
      "Sam Rivera claimed Pasta for Grandma"
    )
  })

  it("names the expense in its own history", () => {
    const value = activity("expense_updated", {
      ...trip,
      actor: me,
      payload: {
        changed_fields: ["amount"],
        expense_description: "Dinner",
      },
    })

    expect(sentence(value, "expenseHistory")).toBe(
      "You updated Dinner in Lisbon trip (amount)"
    )
  })

  it("covers reminders", () => {
    expect(
      sentence(
        activity("reminder_sent", {
          ...trip,
          payload: { subject_person: grandma },
        })
      )
    ).toBe("Sam Rivera reminded Grandma about Lisbon trip")
  })

  it("names the person a reminder or member change is about", () => {
    const aboutMe = { subject_person: me }
    expect(
      sentence(activity("member_added", { ...trip, payload: aboutMe }))
    ).toBe("Sam Rivera added you to Lisbon trip")
    expect(
      sentence(activity("reminder_sent", { ...trip, payload: aboutMe }))
    ).toBe("Sam Rivera reminded you about Lisbon trip")
  })

  it("speaks in the first person for my own actions", () => {
    expect(
      sentence(
        activity("expense_created", {
          ...trip,
          actor: me,
          payload: { expense_description: "Groceries" },
        })
      )
    ).toBe("You added Groceries in Lisbon trip")
  })

  it("falls back for missing actors, descriptions and unknown kinds", () => {
    expect(
      sentence(
        activity("expense_created", {
          actor: null as unknown as Person,
          payload: {},
        })
      )
    ).toBe("Someone added an expense")
    expect(sentence(activity("something_new"))).toBe(
      "Sam Rivera updated the ledger"
    )
  })
})

describe("activityAmountLabel", () => {
  const money = {
    currency: "EUR",
    total_minor: 8420,
  }

  it("signs a lent expense with my effect", () => {
    expect(
      activityAmountLabel(
        activity("expense_created", { my_effect_minor: 4210, payload: money }),
        "USD"
      )
    ).toEqual({
      amountMinor: 4210,
      currency: "EUR",
      sign: "+",
      tone: "owed",
      word: "lent",
    })
  })

  it("signs a borrowed expense with my effect", () => {
    expect(
      activityAmountLabel(
        activity("expense_updated", { my_effect_minor: -4210, payload: money }),
        "USD"
      )
    ).toEqual({
      amountMinor: 4210,
      currency: "EUR",
      sign: "-",
      tone: "owe",
      word: "borrowed",
    })
  })

  it("shows the total with no sign when I am not involved", () => {
    expect(
      activityAmountLabel(
        activity("expense_created", { my_effect_minor: 0, payload: money }),
        "USD"
      )
    ).toEqual({
      amountMinor: 8420,
      currency: "EUR",
      sign: null,
      tone: "muted",
      word: null,
    })
    expect(
      activityAmountLabel(
        activity("expense_restored", { my_effect_minor: 4210, payload: money }),
        "USD"
      )
    ).toMatchObject({ sign: "+", word: "lent" })
    expect(activityAmountLabel(activity("expense_created"), "USD")).toBeNull()
  })

  it("reads payments as paid or received, signed the way cash moves", () => {
    const payload = { currency: "USD", total_minor: 1000 }
    expect(
      activityAmountLabel(
        activity("payment_recorded", { my_effect_minor: 1000, payload }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      sign: "-",
      tone: "owe",
      word: "paid",
    })
    expect(
      activityAmountLabel(
        activity("payment_updated", { my_effect_minor: -1000, payload }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      sign: "+",
      tone: "owed",
      word: "received",
    })
    expect(
      activityAmountLabel(
        activity("payment_recorded", { my_effect_minor: 0, payload }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: null,
    })
  })

  it("shows a deleted expense as its total, removed, in the neutral tone", () => {
    expect(
      activityAmountLabel(
        activity("expense_deleted", {
          my_effect_minor: -4210,
          payload: { currency: "USD", total_minor: 3600 },
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 3600,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "removed",
    })
  })

  it("shows an item claim's line amount", () => {
    const payload = { currency: "USD", item_name: "Pasta", total_minor: 2400 }
    expect(
      activityAmountLabel(
        activity("item_claimed", { my_effect_minor: -4210, payload }),
        "USD"
      )
    ).toEqual({
      amountMinor: 2400,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "claimed",
    })
    expect(
      activityAmountLabel(activity("item_unclaimed", { payload }), "USD")
    ).toMatchObject({ amountMinor: 2400, word: "unclaimed" })
  })

  it("never shows an amount for comments, conversions or member changes", () => {
    const payload = { currency: "CAD", total_minor: 186400 }
    for (const kind of [
      "comment_added",
      "currency_converted",
      "conversion_deleted",
      "conversion_restored",
      "group_created",
      "member_added",
      "reminder_sent",
    ]) {
      expect(
        activityAmountLabel(
          activity(kind, { my_effect_minor: 1864, payload }),
          "USD"
        )
      ).toBeNull()
    }
  })

  it("falls back to the default currency for an effect with no payload currency", () => {
    expect(
      activityAmountLabel(
        activity("expense_created", {
          my_effect_minor: -500,
          payload: { currency: "" },
        }),
        "USD"
      )
    ).toMatchObject({ currency: "USD", sign: "-", word: "borrowed" })
  })
})

describe("new since last visit", () => {
  it("collects unread ids the visit has not seen yet", () => {
    const rows = [
      activity("expense_created", { id: "a1", read: false }),
      activity("expense_created", { id: "a2", read: true }),
      activity("expense_created", { id: "a3", read: false }),
    ]
    expect(collectNewActivityIds([], rows)).toEqual(["a1", "a3"])
    expect(collectNewActivityIds(["a1"], rows)).toEqual(["a1", "a3"])
    expect(
      collectNewActivityIds(
        ["a1", "a3"],
        [activity("payment_recorded", { id: "a4", read: false }), ...rows]
      )
    ).toEqual(["a1", "a3", "a4"])
  })

  it("partitions the fresh block from the rest, keeping order", () => {
    const rows = [
      activity("expense_created", { id: "a1", read: false }),
      activity("expense_created", { id: "a2", read: true }),
      activity("expense_created", { id: "a3", read: false }),
    ]
    expect(partitionNewActivities(rows, ["a3"])).toEqual({
      fresh: [rows[2]],
      rest: [rows[0], rows[1]],
    })
    expect(partitionNewActivities(rows, [])).toEqual({ fresh: [], rest: rows })
    expect(partitionNewActivities(rows, ["a1", "a2"])).toEqual({
      fresh: [rows[0]],
      rest: [rows[1], rows[2]],
    })
  })
})

describe("activityTarget", () => {
  it("opens the expense when the activity has one", () => {
    expect(
      activityTarget(
        activity("expense_created", { expense_id: "e1", group_id: "g1" }),
        meId
      )
    ).toEqual({ id: "e1", kind: "expense" })
  })

  it("falls back to the group", () => {
    expect(
      activityTarget(activity("group_created", { group_id: "g1" }), meId)
    ).toEqual({
      id: "g1",
      kind: "group",
    })
  })

  it("opens the other person when there is no expense or group", () => {
    expect(
      activityTarget(
        activity("member_added", { payload: { subject_person: grandma } }),
        meId
      )
    ).toEqual({ id: grandma.id, kind: "friend" })
    expect(
      activityTarget(activity("expense_created", { actor: sam }), meId)
    ).toEqual({
      id: samId,
      kind: "friend",
    })
  })

  it("has nowhere to go for my own actions", () => {
    expect(
      activityTarget(
        activity("member_added", {
          actor: me,
          payload: { subject_person: me },
        }),
        meId
      )
    ).toBeNull()
  })

  it("opens the conversion behind a converted, undone or restored one", () => {
    for (const kind of [
      "currency_converted",
      "conversion_deleted",
      "conversion_restored",
    ]) {
      expect(
        activityTarget(
          activity(kind, { expense_id: "e1", group_id: "g1" }),
          meId
        )
      ).toEqual({ id: "e1", kind: "conversion" })
    }
  })
})

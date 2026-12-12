import { describe, expect, it } from "vitest"

import { activityEffect, activityTarget, describeActivity } from "./activity"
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

  it("renders no quote for an empty comment body", () => {
    const expected = "Sam Rivera commented on Dinner in Lisbon trip"
    for (const comment_body of ["", "   "]) {
      expect(
        sentence(
          activity("comment_added", {
            ...trip,
            payload: { comment_body, expense_description: "Dinner" },
          })
        )
      ).toBe(expected)
    }
  })

  it("truncates long comments", () => {
    const body = "a".repeat(120)
    const text = sentence(
      activity("comment_added", { payload: { comment_body: body } })
    )

    expect(text).toContain("\u2026")
    expect(text).not.toContain(body)
  })

  it("includes the amount for payments", () => {
    const payload = { currency: "USD", total_minor: 4210 }
    expect(sentence(activity("payment_recorded", { ...trip, payload }))).toBe(
      "Sam Rivera recorded $42.10 payment in Lisbon trip"
    )
    expect(sentence(activity("payment_updated", { ...trip, payload }))).toBe(
      "Sam Rivera updated $42.10 payment in Lisbon trip"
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

describe("activityEffect", () => {
  it("reads expense effects as lent or borrowed, with a tone", () => {
    expect(
      activityEffect(
        activity("expense_created", { my_effect_minor: 4210 }),
        "USD"
      )
    ).toEqual({
      amountMinor: 4210,
      currency: "USD",
      label: "you lent",
      tone: "owed",
    })
    expect(
      activityEffect(
        activity("expense_created", { my_effect_minor: -4210 }),
        "USD"
      )
    ).toEqual({
      amountMinor: 4210,
      currency: "USD",
      label: "you borrowed",
      tone: "owe",
    })
  })

  it("reads payment effects as paid or received, on the muted tone", () => {
    expect(
      activityEffect(
        activity("payment_recorded", { my_effect_minor: 1000 }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      label: "you paid",
      tone: "muted",
    })
    expect(
      activityEffect(
        activity("payment_recorded", { my_effect_minor: -1000 }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      label: "you received",
      tone: "muted",
    })
    expect(
      activityEffect(
        activity("payment_updated", { my_effect_minor: -1000 }),
        "USD"
      )
    ).toMatchObject({ label: "you received", tone: "muted" })
  })

  it("never shows a lent or borrowed effect for a conversion", () => {
    const effectFor = (kind: string) =>
      activityEffect(
        activity(kind, { my_effect_minor: 1864, payload: { currency: "CAD" } }),
        "USD"
      )

    expect(effectFor("currency_converted")).toBeNull()
    expect(effectFor("conversion_deleted")).toBeNull()
    expect(effectFor("conversion_restored")).toBeNull()
  })

  it("never shows a lent or borrowed effect for a line claim", () => {
    const effectFor = (kind: string) =>
      activityEffect(
        activity(kind, {
          my_effect_minor: -4210,
          payload: { item_name: "Pasta", currency: "USD", total_minor: 2400 },
        }),
        "USD"
      )

    expect(effectFor("item_claimed")).toBeNull()
    expect(effectFor("item_unclaimed")).toBeNull()
  })

  it("hides the effect of a deleted expense", () => {
    expect(
      activityEffect(
        activity("expense_deleted", { my_effect_minor: -4210 }),
        "USD"
      )
    ).toBeNull()
  })

  it("uses the payload currency and hides zero effects", () => {
    expect(
      activityEffect(
        activity("expense_created", {
          my_effect_minor: -500,
          payload: { currency: "EUR" },
        }),
        "USD"
      )
    ).toMatchObject({ currency: "EUR" })
    expect(activityEffect(activity("group_created"), "USD")).toBeNull()
  })

  it("treats an empty payload currency as missing", () => {
    expect(
      activityEffect(
        activity("expense_created", {
          my_effect_minor: -500,
          payload: { currency: "" },
        }),
        "USD"
      )
    ).toMatchObject({ currency: "USD" })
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

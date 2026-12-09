import { describe, expect, it } from "vitest"

import type { ActivityBody, Person } from "~/generated/api/model"

import {
  activityDayKey,
  activityDayLabel,
  activityEffect,
  activityTimeLabel,
  describeActivity,
  groupActivitiesByDay,
  unreadActivityIds,
} from "./activity"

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

const sentence = (value: ActivityBody) =>
  describeActivity(value, meId)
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

  it("covers deleted and restored expenses", () => {
    const payload = { expense_description: "Groceries" }
    expect(sentence(activity("expense_deleted", { ...trip, payload }))).toBe(
      "Sam Rivera deleted Groceries in Lisbon trip"
    )
    expect(sentence(activity("expense_restored", { ...trip, payload }))).toBe(
      "Sam Rivera restored Groceries in Lisbon trip"
    )
  })

  it("quotes a comment on the expense", () => {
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
    ).toBe("Sam Rivera commented on Dinner: “I paid the tip” in Lisbon trip")
  })

  it("truncates long comments", () => {
    const body = "a".repeat(120)
    const text = sentence(
      activity("comment_added", { payload: { comment_body: body } })
    )

    expect(text).toContain("…")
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

  it("has no group to name for a direct conversion", () => {
    expect(
      sentence(activity("currency_converted", { payload: { currency: "CAD" } }))
    ).toBe("Sam Rivera converted balances to CAD")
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
    ).toBe("Sam Rivera undid the conversion of balances to CAD")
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

    expect(
      describeActivity(value, meId, "expenseHistory")
        .map((segment) => segment.text)
        .join("")
    ).toBe("Sam Rivera claimed Pasta for Grandma")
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
  it("reads expense effects as lent or borrowed", () => {
    expect(
      activityEffect(
        activity("expense_created", { my_effect_minor: 4210 }),
        "USD"
      )
    ).toEqual({ amountMinor: 4210, currency: "USD", label: "you lent" })
    expect(
      activityEffect(
        activity("expense_created", { my_effect_minor: -4210 }),
        "USD"
      )
    ).toEqual({ amountMinor: 4210, currency: "USD", label: "you borrowed" })
  })

  it("reads payment effects as paid or received", () => {
    expect(
      activityEffect(
        activity("payment_recorded", { my_effect_minor: 1000 }),
        "USD"
      )
    ).toMatchObject({ amountMinor: 1000, label: "you paid" })
    expect(
      activityEffect(
        activity("payment_recorded", { my_effect_minor: -1000 }),
        "USD"
      )
    ).toMatchObject({ amountMinor: 1000, label: "you received" })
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
})

describe("activity days", () => {
  const now = new Date(2026, 10, 26, 12, 0, 0)
  const at = (year: number, month: number, day: number, hour = 9) =>
    new Date(year, month - 1, day, hour, 0, 0).toISOString()

  it("keys and labels today, yesterday and older days", () => {
    expect(activityDayKey(at(2026, 11, 26))).toBe("2026-11-26")
    expect(activityDayLabel(at(2026, 11, 26), now)).toBe("Today")
    expect(activityDayLabel(at(2026, 11, 25), now)).toBe("Yesterday")
    expect(activityDayLabel(at(2026, 11, 24), now)).toBe("Tue, Nov 24")
    expect(activityDayLabel(at(2025, 11, 24), now)).toBe("Mon, Nov 24, 2025")
  })

  it("groups activities by day, keeping order", () => {
    const days = groupActivitiesByDay(
      [
        activity("expense_created", {
          created_at: at(2026, 11, 26, 11),
          id: "a1",
        }),
        activity("payment_recorded", {
          created_at: at(2026, 11, 26, 9),
          id: "a2",
        }),
        activity("group_created", {
          created_at: at(2026, 11, 25, 20),
          id: "a3",
        }),
      ],
      now
    )

    expect(
      days.map((day) => [day.label, day.activities.map((item) => item.id)])
    ).toEqual([
      ["Today", ["a1", "a2"]],
      ["Yesterday", ["a3"]],
    ])
  })

  it("formats a time of day", () => {
    expect(activityTimeLabel(at(2026, 11, 26, 15))).toMatch(/3:00/)
  })
})

describe("unreadActivityIds", () => {
  it("collects only unread ids", () => {
    expect(
      unreadActivityIds([
        activity("expense_created", { id: "a1", read: false }),
        activity("expense_created", { id: "a2", read: true }),
        activity("expense_created", { id: "a3", read: false }),
      ])
    ).toEqual(["a1", "a3"])
  })
})

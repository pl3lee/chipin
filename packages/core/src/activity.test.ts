import { describe, expect, it } from "vitest"

import {
  ACTIVITY_LABELS,
  activityAmountLabel,
  activityReadBatches,
  activityTarget,
  commentForActivity,
  describeActivity,
  nextUnreadCount,
  setActivitiesRead,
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

    expect(sentence(value)).toBe("Sam Rivera added Groceries")
    expect(
      describeActivity(value, meId)
        .filter((segment) => segment.emphasis)
        .map((segment) => segment.text)
    ).toEqual(["Sam Rivera", "Groceries"])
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
    ).toBe("Sam Rivera updated Groceries (total, date)")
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
    ).toBe("Sam Rivera updated Groceries")
  })

  it("covers deleted and restored expenses", () => {
    const payload = { expense_description: "Groceries" }
    expect(sentence(activity("expense_deleted", { ...trip, payload }))).toBe(
      "Sam Rivera deleted Groceries"
    )
    expect(sentence(activity("expense_restored", { ...trip, payload }))).toBe(
      "Sam Rivera restored Groceries"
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
    ).toBe("Sam Rivera commented on Dinner: \u201cI paid the tip\u201d")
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
      "Sam Rivera recorded a payment"
    )
    expect(sentence(activity("payment_updated", { ...trip, payload }))).toBe(
      "Sam Rivera updated a payment"
    )
  })

  it("keeps the recorded amount in a payment history sentence", () => {
    const payload = { currency: "USD", total_minor: 4210 }
    expect(
      sentence(
        activity("payment_recorded", { ...trip, payload }),
        "expenseHistory"
      )
    ).toBe("Sam Rivera recorded $42.10 payment in Lisbon trip")
    expect(
      sentence(
        activity("payment_updated", { ...trip, payload }),
        "expenseHistory"
      )
    ).toBe("Sam Rivera updated $42.10 payment in Lisbon trip")
  })

  it("treats an empty payment currency as missing", () => {
    expect(
      sentence(
        activity("payment_recorded", {
          ...trip,
          payload: { currency: "", total_minor: 4210 },
        })
      )
    ).toBe("Sam Rivera recorded a payment")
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

  it("names a direct balance for a direct conversion by someone else", () => {
    const value = activity("currency_converted", {
      payload: { currency: "CAD" },
    })
    expect(sentence(value)).toBe("Sam Rivera converted a direct balance to CAD")
    expect(
      describeActivity(value, meId)
        .filter((segment) => segment.emphasis)
        .map((segment) => segment.text)
    ).toEqual(["Sam Rivera", "CAD"])
  })

  it("says your balance for my own direct conversion", () => {
    const value = activity("currency_converted", {
      actor: me,
      payload: { currency: "CAD" },
    })
    expect(sentence(value)).toBe("You converted your balance to CAD")
  })

  it("reads an undone and a restored conversion", () => {
    const payload = { currency: "CAD" }
    expect(sentence(activity("conversion_deleted", { ...trip, payload }))).toBe(
      "Sam Rivera undid the Lisbon trip conversion to CAD"
    )
    expect(
      sentence(activity("conversion_restored", { ...trip, payload }))
    ).toBe("Sam Rivera restored the Lisbon trip conversion to CAD")
    expect(
      sentence(activity("conversion_deleted", { payload: { currency: "CAD" } }))
    ).toBe("Sam Rivera undid a CAD conversion")
    expect(
      sentence(
        activity("conversion_restored", { payload: { currency: "CAD" } })
      )
    ).toBe("Sam Rivera restored a CAD conversion")
    expect(
      sentence(
        activity("conversion_deleted", {
          actor: me,
          payload: { currency: "USD", subject_person: sam },
        })
      )
    ).toBe("You undid the USD conversion with Sam Rivera")
    expect(
      sentence(
        activity("conversion_restored", {
          actor: me,
          payload: { subject_person: sam },
        })
      )
    ).toBe("You restored the conversion with Sam Rivera")
  })

  it("leaves the group out of a feed payment sentence with no amount", () => {
    expect(
      sentence(
        activity("payment_recorded", {
          ...trip,
          payload: { currency: "USD" },
        })
      )
    ).toBe("Sam Rivera recorded a payment")
  })

  it("leaves the group out of a feed payment update with no amount", () => {
    expect(
      sentence(
        activity("payment_updated", {
          ...trip,
          payload: { currency: "USD" },
        })
      )
    ).toBe("Sam Rivera updated a payment")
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
      "Sam Rivera added Grandma"
    )
    expect(sentence(activity("member_removed", { ...trip, payload }))).toBe(
      "Sam Rivera removed Grandma"
    )
    expect(
      sentence(activity("member_added", { ...trip, payload }), "expenseHistory")
    ).toBe("Sam Rivera added Grandma to Lisbon trip")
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

    expect(sentence(value)).toBe("Grandma claimed their place")
    expect(sentence({ ...value, actor: me })).toBe("You claimed your place")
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
    ).toBe("Sam Rivera added you")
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
    ).toBe("You added Groceries")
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
  const moneySubject = {
    subject_expense: {
      currency: "EUR",
      kind: "expense" as const,
      total_minor: 8420,
    },
  }

  it("names a lent expense above an unsigned amount", () => {
    expect(
      activityAmountLabel(
        activity("expense_created", {
          my_effect_minor: 4210,
          payload: money,
          ...moneySubject,
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 4210,
      currency: "EUR",
      sign: null,
      tone: "owed",
      word: "You lent",
    })
  })

  it("names a borrowed expense above an unsigned amount", () => {
    expect(
      activityAmountLabel(
        activity("expense_updated", {
          my_effect_minor: -4210,
          payload: money,
          ...moneySubject,
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 4210,
      currency: "EUR",
      sign: null,
      tone: "owe",
      word: "You borrowed",
    })
  })

  it("prefers the live currency and total over the recorded payload", () => {
    const live = {
      subject_expense: {
        currency: "CAD",
        kind: "expense" as const,
        total_minor: 5555,
      },
    }
    expect(
      activityAmountLabel(
        activity("expense_created", {
          my_effect_minor: 4210,
          payload: { currency: "USD", total_minor: 9999 },
          ...live,
        }),
        "USD"
      )
    ).toMatchObject({ amountMinor: 4210, currency: "CAD" })
    expect(
      activityAmountLabel(
        activity("expense_created", {
          my_effect_minor: 0,
          payload: { currency: "USD", total_minor: 9999 },
          ...live,
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 5555,
      currency: "CAD",
      sign: null,
      tone: "muted",
      word: "Total",
    })
  })

  it("words a zero-effect expense as its total", () => {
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
      word: "Total",
    })
    expect(activityAmountLabel(activity("expense_created"), "USD")).toBeNull()
  })

  it("reads payments as paid or received with no sign", () => {
    const payload = { currency: "USD", total_minor: 1000 }
    const live = {
      subject_expense: {
        currency: "USD",
        kind: "payment" as const,
        total_minor: 1000,
      },
    }
    expect(
      activityAmountLabel(
        activity("payment_recorded", {
          my_effect_minor: 1000,
          payload,
          ...live,
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "You paid",
    })
    expect(
      activityAmountLabel(
        activity("payment_updated", {
          my_effect_minor: -1000,
          payload,
          ...live,
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "You received",
    })
    expect(
      activityAmountLabel(
        activity("payment_recorded", { my_effect_minor: 0, payload, ...live }),
        "USD"
      )
    ).toEqual({
      amountMinor: 1000,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "Total",
    })
  })

  it("words a restored payment as a payment", () => {
    const payload = { currency: "USD", total_minor: 12000 }
    const live = {
      subject_expense: {
        currency: "USD",
        kind: "payment" as const,
        total_minor: 12000,
      },
    }
    expect(
      activityAmountLabel(
        activity("expense_restored", {
          my_effect_minor: -12000,
          payload,
          ...live,
        }),
        "USD"
      )
    ).toEqual({
      amountMinor: 12000,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "You received",
    })
    expect(
      activityAmountLabel(
        activity("expense_restored", {
          my_effect_minor: 12000,
          payload,
          ...live,
        }),
        "USD"
      )
    ).toMatchObject({ amountMinor: 12000, sign: null, word: "You paid" })
  })

  it("words a restored expense as an expense, and an unkinded restore as its total", () => {
    const payload = { currency: "USD", total_minor: 12000 }
    expect(
      activityAmountLabel(
        activity("expense_restored", {
          subject_expense: {
            currency: "USD",
            kind: "expense" as const,
            total_minor: 12000,
          },
          my_effect_minor: 12000,
          payload,
        }),
        "USD"
      )
    ).toMatchObject({ amountMinor: 12000, sign: null, word: "You lent" })
    expect(
      activityAmountLabel(
        activity("expense_restored", { my_effect_minor: -12000, payload }),
        "USD"
      )
    ).toEqual({
      amountMinor: 12000,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "Total",
    })
  })

  it("shows the recorded total, neutral, when there is no live subject", () => {
    const payload = { currency: "USD", total_minor: 8420 }
    expect(
      activityAmountLabel(
        activity("expense_created", { my_effect_minor: 4210, payload }),
        "USD"
      )
    ).toEqual({
      amountMinor: 8420,
      currency: "USD",
      sign: null,
      tone: "muted",
      word: "Total",
    })
    expect(
      activityAmountLabel(
        activity("payment_recorded", {
          my_effect_minor: -1000,
          payload: { currency: "USD", total_minor: 1000 },
        }),
        "USD"
      )
    ).toMatchObject({ amountMinor: 1000, sign: null, word: "Total" })
  })

  it("shows a deleted expense as its recorded total, removed, in the neutral tone", () => {
    expect(
      activityAmountLabel(
        activity("expense_deleted", {
          subject_expense: {
            currency: "CAD",
            kind: "expense" as const,
            total_minor: 9999,
          },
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
      word: "Removed",
    })
  })

  it("shows an item claim's recorded line amount", () => {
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
      word: "Claimed",
    })
    expect(
      activityAmountLabel(activity("item_unclaimed", { payload }), "USD")
    ).toMatchObject({ amountMinor: 2400, word: "Unclaimed" })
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
          activity(kind, {
            subject_expense: {
              currency: "CAD",
              kind: "expense" as const,
              total_minor: 186400,
            },
            my_effect_minor: 1864,
            payload,
          }),
          "USD"
        )
      ).toBeNull()
    }
  })

  it("falls back to the default currency for an effect with no live or payload currency", () => {
    expect(
      activityAmountLabel(
        activity("expense_created", {
          my_effect_minor: -500,
          payload: { currency: "" },
          subject_expense: { currency: "", kind: "expense", total_minor: 500 },
        }),
        "USD"
      )
    ).toMatchObject({
      amountMinor: 500,
      currency: "USD",
      sign: null,
      word: "You borrowed",
    })
  })
})

describe("ACTIVITY_LABELS", () => {
  it("writes empty-state titles without a full stop", () => {
    expect(ACTIVITY_LABELS.nothingFromOthers).toBe("Nothing from others yet")
    expect(ACTIVITY_LABELS.nothingYet).toBe("Nothing has happened yet")
    expect(ACTIVITY_LABELS.showAllActivity).toBe("Show all activity")
  })
})

describe("activityReadBatches", () => {
  it("batches only the unread ids, in order, at the read cap", () => {
    const rows = [
      activity("expense_created", { id: "a1", read: false }),
      activity("expense_created", { id: "a2", read: true }),
      activity("expense_created", { id: "a3", read: false }),
    ]
    expect(activityReadBatches(rows)).toEqual([["a1", "a3"]])
    expect(activityReadBatches([])).toEqual([])

    const many = Array.from({ length: 205 }, (_, index) =>
      activity("expense_created", { id: "u" + index, read: false })
    )
    const batches = activityReadBatches(many)
    expect(batches.map((batch) => batch.length)).toEqual([200, 5])
    expect(batches[0]?.[0]).toBe("u0")
    expect(batches[1]?.[4]).toBe("u204")
  })
})

describe("setActivitiesRead", () => {
  const rows = () => [
    activity("expense_created", { id: "a1", read: false }),
    activity("expense_created", { id: "a2", read: true }),
    activity("expense_created", { id: "a3", read: false }),
  ]

  it("marks named unread rows across pages and reports each flipped id once", () => {
    const pages = [rows(), rows()]
    const result = setActivitiesRead(pages, new Set(["a1", "a2"]))
    expect(result.flipped).toEqual(["a1"])
    expect(result.pages[0]?.map((item) => item.read)).toEqual([
      true,
      true,
      false,
    ])
    expect(pages[0]?.[0]?.read).toBe(false)
  })

  it("marks every unread row when ids is null", () => {
    const result = setActivitiesRead([rows()], null)
    expect(result.flipped).toEqual(["a1", "a3"])
    expect(result.pages[0]?.every((item) => item.read)).toBe(true)
  })
})

describe("nextUnreadCount", () => {
  it("zeroes the count for a mark-all read", () => {
    expect(nextUnreadCount(52, null, 20)).toBe(0)
  })

  it("lowers the count by the flipped rows and never below zero", () => {
    expect(nextUnreadCount(52, new Set(["a1"]), 1)).toBe(51)
    expect(nextUnreadCount(1, new Set(["a1"]), 5)).toBe(0)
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

describe("commentForActivity", () => {
  const event = activity("comment_added", {
    expense_id: "dinner",
    payload: { comment_body: "Looks good." },
  })
  const comment = {
    author: sam,
    body: "Looks good.",
    created_at: "2026-11-26T10:30:00-05:00",
    id: "original",
  }

  it("requires the author, full body and same creation instant", () => {
    expect(
      commentForActivity(event, "dinner", [
        { ...comment, id: "edited-text", body: "Looks good. Thanks!" },
        { ...comment, id: "another-author", author: me },
        { ...comment, id: "later", created_at: "2026-11-26T15:31:00Z" },
        comment,
      ])
    ).toBe("original")
  })

  it("falls back when two visible comments match the timestamp and body", () => {
    expect(
      commentForActivity(event, "dinner", [
        comment,
        { ...comment, id: "another" },
      ])
    ).toBeNull()
  })

  it("falls back when the comment is absent or the activity cannot identify it", () => {
    expect(commentForActivity(event, "dinner", [])).toBeNull()
    expect(commentForActivity(event, "lunch", [comment])).toBeNull()
    expect(
      commentForActivity({ ...event, kind: "expense_updated" }, "dinner", [
        comment,
      ])
    ).toBeNull()
    expect(
      commentForActivity({ ...event, created_at: "unknown" }, "dinner", [
        comment,
      ])
    ).toBeNull()
    expect(
      commentForActivity({ ...event, actor: null }, "dinner", [comment])
    ).toBeNull()
    expect(
      commentForActivity({ ...event, payload: {} }, "dinner", [comment])
    ).toBeNull()
  })
})

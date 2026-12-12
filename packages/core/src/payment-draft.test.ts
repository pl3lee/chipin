import { describe, expect, it } from "vitest"

import type { Person } from "./generated/model"
import {
  paymentPeople,
  suggestionLine,
  validatePaymentDraft,
} from "./payment-draft"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

describe("suggestionLine", () => {
  const me = person("me", "Dev User")
  const alex = person("alex", "Alex Chen")

  it("names me first and the receiver as the other person when I am paying", () => {
    expect(suggestionLine({ from: me, to: alex }, "me")).toEqual({
      afterName: "",
      beforeName: "You owe",
      iOwe: true,
      other: alex,
    })
  })

  it("names the other person first when they are paying", () => {
    expect(suggestionLine({ from: alex, to: me }, "me")).toEqual({
      afterName: "owes you",
      beforeName: "",
      iOwe: false,
      other: alex,
    })
  })
})

describe("paymentPeople", () => {
  const me = person("me", "Dev User")

  it("adds me once and sorts everyone by name", () => {
    expect(
      paymentPeople({
        me,
        people: [person("b", "Zoe Blake"), person("a", "Alex Chen"), me],
      }).map((entry) => entry.name)
    ).toEqual(["Alex Chen", "Dev User", "Zoe Blake"])
  })

  it("works without friends or without me", () => {
    expect(paymentPeople({ me: null, people: null })).toEqual([])
    expect(paymentPeople({ me: null, people: [person("a", "Alex")] })).toEqual([
      person("a", "Alex"),
    ])
  })

  it("keeps the edited payment's payer and receiver when they are no longer listed", () => {
    const removed = person("gone", "Removed Friend")
    const people = paymentPeople({
      me,
      payment: {
        payers: [{ person: removed }],
        shares: [{ person: person("sam", "Sam Rivera") }],
      },
      people: [person("a", "Alex Chen")],
    })
    expect(people.map((entry) => entry.id)).toEqual(["a", "me", "gone", "sam"])
  })
})

describe("validatePaymentDraft", () => {
  const draft = {
    amount: "12.50",
    currency: "USD",
    date: "2026-11-20",
    fromId: "me",
    notes: "  thanks  ",
    toId: "alex",
  }

  it("builds the payment body with the group when there is one", () => {
    expect(validatePaymentDraft(draft, "g1")).toEqual({
      ok: true,
      body: {
        amount_minor: 1250,
        currency: "USD",
        date: "2026-11-20",
        from_person_id: "me",
        group_id: "g1",
        notes: "thanks",
        to_person_id: "alex",
      },
    })
  })

  it("omits the group for a direct payment", () => {
    const result = validatePaymentDraft(draft, null)

    expect(result.ok).toBe(true)
    expect(result.ok && "group_id" in result.body).toBe(false)
  })

  it("needs two people", () => {
    expect(validatePaymentDraft({ ...draft, toId: "" }, null)).toEqual({
      ok: false,
      message: "Choose who paid and who received the payment.",
    })
    expect(validatePaymentDraft({ ...draft, toId: "me" }, null)).toEqual({
      ok: false,
      message: "A payment needs two different people.",
    })
  })

  it("accepts an arithmetic amount", () => {
    const result = validatePaymentDraft({ ...draft, amount: "40+12.5" }, null)

    expect(result.ok && result.body.amount_minor).toBe(5250)
  })

  it("rejects an amount that is not positive", () => {
    expect(validatePaymentDraft({ ...draft, amount: "0" }, null)).toEqual({
      ok: false,
      message: "Enter an amount greater than zero.",
    })
    expect(validatePaymentDraft({ ...draft, amount: "twelve" }, null)).toEqual({
      ok: false,
      message: '"t" is not part of an amount.',
    })
  })

  it("rounds to the currency's minor units", () => {
    const result = validatePaymentDraft(
      { ...draft, amount: "500.4", currency: "JPY" },
      null
    )

    expect(result.ok && result.body.amount_minor).toBe(500)
  })
})

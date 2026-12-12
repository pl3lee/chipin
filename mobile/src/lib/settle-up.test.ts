import type { Person } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import {
  offsetDateISO,
  paymentPeople,
  suggestionPhrase,
  suggestionSentence,
  validatePaymentDraft,
} from "./settle-up"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

describe("suggestionPhrase", () => {
  it("names me first when I am paying", () => {
    expect(suggestionPhrase("me", "me")).toEqual({
      afterName: "",
      beforeName: "You owe",
      iOwe: true,
    })
  })

  it("names the other person first when they are paying", () => {
    expect(suggestionPhrase("alex", "me")).toEqual({
      afterName: "owes you",
      beforeName: "",
      iOwe: false,
    })
  })
})

describe("suggestionSentence", () => {
  it("reads 'You owe <name>' when I am the payer", () => {
    expect(
      suggestionSentence({
        fromId: "me",
        meId: "me",
        otherName: "Alex Rivera",
      })
    ).toBe("You owe Alex Rivera")
  })

  it("reads '<name> owes you' when the other person is the payer", () => {
    expect(
      suggestionSentence({
        fromId: "alex",
        meId: "me",
        otherName: "Alex Rivera",
      })
    ).toBe("Alex Rivera owes you")
  })
})

describe("offsetDateISO", () => {
  it("shifts back a day across a month boundary", () => {
    expect(offsetDateISO(-1, new Date(2026, 2, 1))).toBe("2026-02-28")
  })

  it("shifts forward across a year boundary", () => {
    expect(offsetDateISO(1, new Date(2026, 11, 31))).toBe("2027-01-01")
  })
})

describe("paymentPeople", () => {
  it("adds me once and sorts everyone by name", () => {
    const me = person("me", "Dev User")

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

  it("rejects an amount that is not positive", () => {
    expect(validatePaymentDraft({ ...draft, amount: "0" }, null)).toEqual({
      ok: false,
      message: "Enter an amount greater than zero.",
    })
    expect(validatePaymentDraft({ ...draft, amount: "twelve" }, null)).toEqual({
      ok: false,
      message: "Enter an amount such as 12.40.",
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

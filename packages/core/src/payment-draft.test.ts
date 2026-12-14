import { describe, expect, it } from "vitest"

import type { Person } from "./generated/model"
import {
  debtForPair,
  paymentPeople,
  paymentWarnings,
  recordedPaymentLine,
  recordedPaymentMessage,
  settlingDirection,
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

  it("needs two people, named for the direction", () => {
    expect(validatePaymentDraft({ ...draft, toId: "" }, null, "me")).toEqual({
      ok: false,
      message: "Pick who you paid",
    })
    expect(
      validatePaymentDraft({ ...draft, fromId: "", toId: "me" }, null, "me")
    ).toEqual({ ok: false, message: "Pick who paid you" })
    expect(validatePaymentDraft({ ...draft, toId: "me" }, null, "me")).toEqual({
      ok: false,
      message: "A payment needs two different people",
    })
  })

  it("asks for an amount in short words", () => {
    expect(validatePaymentDraft({ ...draft, amount: "" }, null, "me")).toEqual({
      ok: false,
      message: "Enter an amount to continue",
    })
  })

  it("accepts an arithmetic amount", () => {
    const result = validatePaymentDraft({ ...draft, amount: "40+12.5" }, null)

    expect(result.ok && result.body.amount_minor).toBe(5250)
  })

  it("rejects an amount that is not positive", () => {
    expect(validatePaymentDraft({ ...draft, amount: "0" }, null)).toEqual({
      ok: false,
      message: "Enter an amount greater than zero",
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
describe("paymentWarnings", () => {
  const base = {
    amountMinor: 20000,
    currency: "USD",
    date: "2026-11-20",
    expectedMinor: 17334,
    otherName: "Avery",
    owedByMe: false,
    today: "2026-11-20",
  }

  it("warns by the extra over what the other person owes", () => {
    expect(paymentWarnings(base)).toEqual([
      "That is $26.66 more than Avery owes",
    ])
    expect(paymentWarnings({ ...base, owedByMe: true })).toEqual([
      "That is $26.66 more than you owe Avery",
    ])
  })

  it("stays quiet at or under the owed amount, and without one", () => {
    expect(paymentWarnings({ ...base, amountMinor: 17334 })).toEqual([])
    expect(paymentWarnings({ ...base, amountMinor: null })).toEqual([])
    expect(paymentWarnings({ ...base, expectedMinor: null })).toEqual([])
  })

  it("warns about a future date without blocking", () => {
    expect(
      paymentWarnings({ ...base, amountMinor: 17334, date: "2026-11-21" })
    ).toEqual(["This date is in the future."])
  })
})

describe("recordedPaymentMessage", () => {
  const base = {
    balanceMinor: 17334,
    currency: "USD",
    otherName: "Avery",
    paymentMinor: 20000,
  }

  it("names the new balance after an overpayment", () => {
    expect(recordedPaymentMessage({ ...base, iPaid: false })).toBe(
      "Recorded \u00b7 You owe Avery $26.66 now"
    )
  })

  it("names the new balance after paying what I owe", () => {
    expect(
      recordedPaymentMessage({
        balanceMinor: -17334,
        currency: "USD",
        iPaid: true,
        otherName: "Avery",
        paymentMinor: 10000,
      })
    ).toBe("Recorded \u00b7 You owe Avery $73.34 now")
  })

  it("says settled up when the payment clears the balance", () => {
    expect(
      recordedPaymentMessage({ ...base, iPaid: false, paymentMinor: 17334 })
    ).toBe("Recorded \u00b7 You and Avery are settled up")
    expect(
      recordedPaymentMessage({
        balanceMinor: -17334,
        currency: "USD",
        iPaid: true,
        otherName: "Avery",
        paymentMinor: 17334,
      })
    ).toBe("Recorded \u00b7 You and Avery are settled up")
  })

  it("says the other person owes me after I pay them more", () => {
    expect(recordedPaymentMessage({ ...base, iPaid: true })).toBe(
      "Recorded \u00b7 Avery owes you $373.34 now"
    )
  })

  it("falls back to a plain recorded message without a known balance", () => {
    expect(
      recordedPaymentMessage({ ...base, balanceMinor: null, iPaid: true })
    ).toBe("Recorded")
  })
})

describe("recordedPaymentLine", () => {
  const base = {
    balanceMinor: 17334,
    currency: "USD",
    otherName: "Avery",
    paymentMinor: 20000,
  }

  it("splits the money out of the message", () => {
    expect(recordedPaymentLine({ ...base, iPaid: false })).toEqual({
      amount: "$26.66",
      prefix: "Recorded \u00b7 You owe Avery ",
      suffix: " now",
      text: "Recorded \u00b7 You owe Avery $26.66 now",
    })
  })

  it("has no money when settled up or without a known balance", () => {
    expect(
      recordedPaymentLine({ ...base, iPaid: false, paymentMinor: 17334 })
    ).toEqual({
      amount: null,
      prefix: "Recorded \u00b7 You and Avery are settled up",
      suffix: "",
      text: "Recorded \u00b7 You and Avery are settled up",
    })
    expect(
      recordedPaymentLine({ ...base, balanceMinor: null, iPaid: true })
    ).toEqual({
      amount: null,
      prefix: "Recorded",
      suffix: "",
      text: "Recorded",
    })
  })
})

describe("debtForPair", () => {
  const me = person("me", "Dev User")
  const avery = person("avery", "Avery")
  const direct = {
    amount_minor: 17334,
    currency: "USD",
    from: avery,
    group_id: null,
    to: me,
  }
  const maple = { ...direct, group_id: "maple" }

  it("finds the debt in one counterparty, group and currency", () => {
    expect(debtForPair([direct], "me", "avery", "USD", null)).toBe(direct)
    expect(debtForPair([maple], "me", "avery", "USD", "maple")).toBe(maple)
    expect(debtForPair([direct], "me", "sam", "USD", null)).toBeNull()
    expect(debtForPair([direct], "me", "avery", "EUR", null)).toBeNull()
  })

  it("keeps two groups with the same currency and amount apart", () => {
    const lisbon = { ...direct, group_id: "lisbon" }

    expect(debtForPair([maple, lisbon], "me", "avery", "USD", "maple")).toBe(
      maple
    )
    expect(debtForPair([maple, lisbon], "me", "avery", "USD", "lisbon")).toBe(
      lisbon
    )
  })

  it("never borrows a debt from another group", () => {
    expect(debtForPair([maple], "me", "avery", "USD", null)).toBeNull()
    expect(debtForPair([direct], "me", "avery", "USD", "maple")).toBeNull()
    expect(
      debtForPair([maple, direct], "me", "avery", "USD", "lisbon")
    ).toBeNull()
  })

  it("treats a missing group as the direct debt", () => {
    const absent = {
      amount_minor: 17334,
      currency: "USD",
      from: avery,
      to: me,
    }

    expect(debtForPair([absent], "me", "avery", "USD", null)).toBe(absent)
  })
})

describe("settlingDirection", () => {
  const me = person("me", "Dev User")
  const avery = person("avery", "Avery")
  const theyPaid = {
    amount_minor: 17334,
    currency: "USD",
    from: avery,
    group_id: null,
    to: me,
  }

  it("settles on the side the debt runs", () => {
    expect(settlingDirection(theyPaid, "me")).toBe(false)
    expect(settlingDirection({ ...theyPaid, from: me, to: avery }, "me")).toBe(
      true
    )
  })

  it("defaults to I paid without a debt", () => {
    expect(settlingDirection(null, "me")).toBe(true)
  })
})

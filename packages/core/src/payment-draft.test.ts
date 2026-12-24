import { describe, expect, it } from "vitest"

import type { Person, SuggestionBody } from "./generated/model"
import {
  blankDraft,
  debtForPair,
  draftKey,
  editDraft,
  isDraftDirty,
  manualDraft,
  paymentAccountError,
  paymentBalance,
  paymentCurrency,
  paymentForm,
  paymentPartiesError,
  paymentPeople,
  paymentProjection,
  paymentWarnings,
  pickedPerson,
  recordedForPayment,
  recordedPayment,
  settlingDirection,
  suggestionDraft,
  suggestionLine,
  suggestionsForPerson,
  swappedSides,
  thirdPartyToggle,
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
        friends: [person("b", "Zoe Blake"), person("a", "Alex Chen"), me],
        groupId: null,
        groupMembers: null,
        me,
      }).map((entry) => entry.name)
    ).toEqual(["Alex Chen", "Dev User", "Zoe Blake"])
  })

  it("works without friends or without me", () => {
    expect(
      paymentPeople({
        friends: null,
        groupId: null,
        groupMembers: null,
        me: null,
      })
    ).toEqual([])
    expect(
      paymentPeople({
        friends: [person("a", "Alex")],
        groupId: null,
        groupMembers: null,
        me: null,
      })
    ).toEqual([person("a", "Alex")])
  })

  it("keeps the edited payment's payer and receiver when they are no longer listed", () => {
    const removed = person("gone", "Removed Friend")
    const people = paymentPeople({
      friends: [person("a", "Alex Chen")],
      groupId: null,
      groupMembers: null,
      me,
      payment: {
        payers: [{ person: removed }],
        shares: [{ person: person("sam", "Sam Rivera") }],
      },
    })
    expect(people.map((entry) => entry.id)).toEqual(["a", "me", "gone", "sam"])
  })

  it("picks the group's members for a grouped payment, never my friends", () => {
    const people = paymentPeople({
      friends: [person("sam", "Sam Rivera")],
      groupId: "trip",
      groupMembers: [person("priya", "Priya Nair"), person("a", "Alex Chen")],
      me,
      payment: {
        payers: [{ person: person("a", "Alex Chen") }],
        shares: [{ person: me }],
      },
    })
    expect(people.map((entry) => entry.id)).toEqual(["a", "me", "priya"])
  })

  it("offers only the recorded parties while the participants read has failed", () => {
    const people = paymentPeople({
      friends: [person("sam", "Sam Rivera")],
      groupId: "trip",
      groupMembers: [
        person("former", "Former Member"),
        person("priya", "Priya Nair"),
      ],
      me,
      participantsFailed: true,
      payment: {
        payers: [{ person: person("a", "Alex Chen") }],
        shares: [{ person: me }],
      },
    })
    expect(people.map((entry) => entry.id)).toEqual(["a", "me"])
  })

  it("names the failed read without repeating the retry", () => {
    expect(paymentPartiesError(null)).toBe("ChipIn couldn't load your friends.")
    expect(paymentPartiesError("trip")).toBe(
      "ChipIn couldn't load this group's members."
    )
    expect(paymentAccountError).toBe("ChipIn couldn't load your account.")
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

const me = person("me", "Dev User")
const avery = person("avery", "Avery")
const sam = person("sam", "Sam Rivera")
const blair = person("blair", "Blair")

type SuggestionInput = {
  amountMinor: number
  currency?: string
  from: Person
  groupId?: string | null
  to: Person
}

const suggestion = (input: SuggestionInput): SuggestionBody => ({
  amount_minor: input.amountMinor,
  currency: input.currency ?? "USD",
  from: input.from,
  group_id: input.groupId ?? null,
  to: input.to,
})

describe("paymentWarnings", () => {
  const debt = suggestion({ amountMinor: 17334, from: avery, to: me })
  const base = {
    amountMinor: 20000,
    currency: "USD",
    date: "2026-11-20",
    debt,
    group: null,
    groupId: null as string | null,
    iPaid: false,
    meId: "me",
    otherName: "Avery",
    today: "2026-11-20",
  }

  it("names the overpay only when the direction settles the debt", () => {
    expect(paymentWarnings(base)).toEqual({
      amount: "That is $26.66 more than Avery owes",
      date: null,
      reverse: null,
    })
    expect(paymentWarnings({ ...base, iPaid: true }).amount).toBeNull()
    expect(
      paymentWarnings({
        ...base,
        debt: suggestion({ amountMinor: 17334, from: me, to: avery }),
        iPaid: true,
      }).amount
    ).toBe("That is $26.66 more than you owe Avery")
  })

  it("stays quiet at or under the settling amount, and without a debt", () => {
    expect(paymentWarnings({ ...base, amountMinor: 17334 })).toEqual({
      amount: null,
      date: null,
      reverse: null,
    })
    expect(paymentWarnings({ ...base, amountMinor: null })).toEqual({
      amount: null,
      date: null,
      reverse: null,
    })
    expect(paymentWarnings({ ...base, debt: null })).toEqual({
      amount: null,
      date: null,
      reverse: null,
    })
  })

  it("names a future date in its own slot", () => {
    expect(
      paymentWarnings({ ...base, amountMinor: 17334, date: "2026-11-21" })
    ).toEqual({
      amount: null,
      date: "This date is in the future.",
      reverse: null,
    })
  })

  it("warns that the reverse direction grows the balance", () => {
    expect(paymentWarnings({ ...base, iPaid: true }).reverse).toBe(
      "This payment increases what Avery owes you."
    )
    expect(
      paymentWarnings({
        ...base,
        debt: suggestion({ amountMinor: 1000, from: me, to: avery }),
        iPaid: false,
      }).reverse
    ).toBe("This payment increases what you owe Avery.")
    expect(paymentWarnings(base).reverse).toBeNull()
    expect(
      paymentWarnings({ ...base, amountMinor: 0, iPaid: true }).reverse
    ).toBeNull()
    expect(
      paymentWarnings({ ...base, amountMinor: null, iPaid: true }).reverse
    ).toBeNull()
  })

  it("names only the group while its details are missing", () => {
    const owed = suggestion({
      amountMinor: 2000,
      from: avery,
      groupId: "maple",
      to: me,
    })
    expect(
      paymentWarnings({ ...base, debt: owed, groupId: "maple", iPaid: true })
        .reverse
    ).toBe("This payment increases the balance in this group.")
    expect(
      paymentWarnings({
        ...base,
        debt: suggestion({
          amountMinor: 2000,
          from: me,
          groupId: "maple",
          to: avery,
        }),
        groupId: "maple",
        iPaid: false,
      }).reverse
    ).toBe("This payment increases the balance in this group.")
  })

  it("keeps a simplified group out of naming a pair edge", () => {
    const sunday = { name: "Sunday suppers", simplified: true }
    expect(
      paymentWarnings({
        ...base,
        group: sunday,
        groupId: "sunday",
        iPaid: true,
      }).reverse
    ).toBe("This payment increases what you are owed in Sunday suppers.")
    expect(
      paymentWarnings({
        ...base,
        debt: suggestion({ amountMinor: 1000, from: me, to: avery }),
        group: sunday,
        groupId: "sunday",
        iPaid: false,
      }).reverse
    ).toBe("This payment increases what you owe in Sunday suppers.")
    expect(
      paymentWarnings({
        ...base,
        group: { name: "Maple Street", simplified: false },
        groupId: "maple",
        iPaid: true,
      }).reverse
    ).toBe("This payment increases what Avery owes you.")
  })
})

describe("paymentBalance", () => {
  it("adds up my direct balance in one currency", () => {
    const owed = suggestion({ amountMinor: 38621, from: me, to: sam })
    const otherCurrency = suggestion({
      amountMinor: 60000,
      currency: "THB",
      from: sam,
      to: me,
    })
    const input = {
      currency: "USD",
      groupId: null,
      meId: "me",
      otherId: sam.id,
      simplified: false,
    }

    expect(
      paymentBalance({ ...input, suggestions: [owed, otherCurrency] })
    ).toBe(-38621)
    expect(paymentBalance({ ...input, suggestions: [] })).toBe(0)
  })

  it("is unknown when the suggestions are not loaded", () => {
    expect(
      paymentBalance({
        currency: "USD",
        groupId: null,
        meId: "me",
        otherId: sam.id,
        simplified: false,
        suggestions: null,
      })
    ).toBeNull()
  })

  it("uses the pair inside an unsimplified group", () => {
    const maple = suggestion({
      amountMinor: 78031,
      from: me,
      groupId: "maple",
      to: avery,
    })
    const lisbon = suggestion({
      amountMinor: 50000,
      from: me,
      groupId: "lisbon",
      to: avery,
    })

    expect(
      paymentBalance({
        currency: "USD",
        groupId: "maple",
        meId: "me",
        otherId: avery.id,
        simplified: false,
        suggestions: [maple, lisbon],
      })
    ).toBe(-78031)
  })

  it("uses my net inside a simplified group", () => {
    const tripAvery = suggestion({
      amountMinor: 3000,
      from: me,
      groupId: "trip",
      to: avery,
    })
    const tripBlair = suggestion({
      amountMinor: 1000,
      from: me,
      groupId: "trip",
      to: blair,
    })
    const someoneElse = suggestion({
      amountMinor: 20000,
      from: avery,
      groupId: "trip",
      to: blair,
    })

    expect(
      paymentBalance({
        currency: "USD",
        groupId: "trip",
        meId: "me",
        otherId: avery.id,
        simplified: true,
        suggestions: [tripAvery, tripBlair, someoneElse],
      })
    ).toBe(-4000)
  })
})

describe("recordedPayment", () => {
  it("names the pair in a direct scope", () => {
    expect(
      recordedPayment({
        balance: -38621,
        currency: "USD",
        iPaid: true,
        otherName: "Sam",
        paymentMinor: 10000,
        scope: { groupName: null, kind: "pair" },
      })
    ).toEqual({
      amount: "$286.21",
      prefix: "Recorded \u00b7 You owe Sam ",
      suffix: " now",
    })
    expect(
      recordedPayment({
        balance: 0,
        currency: "USD",
        iPaid: true,
        otherName: "Sam",
        paymentMinor: 10000,
        scope: { groupName: null, kind: "pair" },
      })
    ).toEqual({
      amount: "$100.00",
      prefix: "Recorded \u00b7 Sam owes you ",
      suffix: " now",
    })
  })

  it("names the group when the pair sits inside one", () => {
    expect(
      recordedPayment({
        balance: -78031,
        currency: "USD",
        iPaid: true,
        otherName: "Alex Chen",
        paymentMinor: 20000,
        scope: { groupName: "Maple Street", kind: "pair" },
      })
    ).toEqual({
      amount: "$580.31",
      prefix: "Recorded \u00b7 You owe Alex Chen ",
      suffix: " in Maple Street now",
    })
  })

  it("names my net in a simplified group", () => {
    expect(
      recordedPayment({
        balance: -4000,
        currency: "USD",
        iPaid: true,
        otherName: "Avery",
        paymentMinor: 2000,
        scope: { groupName: "Trip", kind: "group" },
      })
    ).toEqual({
      amount: "$20.00",
      prefix: "Recorded \u00b7 You owe ",
      suffix: " in Trip now",
    })
  })

  it("says who is owed in a simplified group", () => {
    expect(
      recordedPayment({
        balance: 4000,
        currency: "USD",
        iPaid: false,
        otherName: "Avery",
        paymentMinor: 2000,
        scope: { groupName: "Trip", kind: "group" },
      }).prefix
    ).toBe("Recorded \u00b7 You are owed ")
  })

  it("says settled up in zero and settled cases", () => {
    expect(
      recordedPayment({
        balance: 17334,
        currency: "USD",
        iPaid: false,
        otherName: "Avery",
        paymentMinor: 17334,
        scope: { groupName: null, kind: "pair" },
      })
    ).toEqual({
      amount: null,
      prefix: "Recorded \u00b7 You and Avery are settled up",
      suffix: "",
    })
    expect(
      recordedPayment({
        balance: 17334,
        currency: "USD",
        iPaid: false,
        otherName: "Avery",
        paymentMinor: 17334,
        scope: { groupName: "Trip", kind: "group" },
      }).prefix
    ).toBe("Recorded \u00b7 You are settled up in Trip")
  })

  it("says a plain recorded without a known balance", () => {
    expect(
      recordedPayment({
        balance: null,
        currency: "USD",
        iPaid: true,
        otherName: "Avery",
        paymentMinor: 1000,
        scope: { groupName: null, kind: "pair" },
      })
    ).toEqual({ amount: null, prefix: "Recorded", suffix: "" })
  })
})

describe("suggestionsForPerson", () => {
  const forSam = suggestion({ amountMinor: 38621, from: me, to: sam })
  const forAvery = suggestion({ amountMinor: 78031, from: me, to: avery })

  it("keeps the rows one person is part of", () => {
    expect(suggestionsForPerson([forSam, forAvery], "sam")).toEqual([forSam])
    expect(suggestionsForPerson([forSam, forAvery], null)).toEqual([
      forSam,
      forAvery,
    ])
  })
})

describe("paymentCurrency", () => {
  it("uses the group currency when it is a known one", () => {
    expect(paymentCurrency("EUR", "USD")).toBe("EUR")
  })

  it("falls back from a missing or unknown group currency", () => {
    expect(paymentCurrency(null, "CAD")).toBe("CAD")
    expect(paymentCurrency("XYZ", "CAD")).toBe("CAD")
    expect(paymentCurrency(undefined, undefined)).toBe("USD")
  })
})

describe("debtForPair", () => {
  const direct = suggestion({ amountMinor: 17334, from: avery, to: me })
  const maple = suggestion({
    amountMinor: 17334,
    from: avery,
    groupId: "maple",
    to: me,
  })

  it("finds the debt in one counterparty, group and currency", () => {
    expect(debtForPair([direct], "me", "avery", "USD", null)).toBe(direct)
    expect(debtForPair([maple], "me", "avery", "USD", "maple")).toBe(maple)
    expect(debtForPair([direct], "me", "sam", "USD", null)).toBeNull()
    expect(debtForPair([direct], "me", "avery", "EUR", null)).toBeNull()
  })

  it("keeps two groups with the same currency and amount apart", () => {
    const lisbon = suggestion({
      amountMinor: 17334,
      from: avery,
      groupId: "lisbon",
      to: me,
    })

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
})

describe("settlingDirection", () => {
  const theyPaid = suggestion({ amountMinor: 17334, from: avery, to: me })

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

describe("paymentForm", () => {
  const draft = {
    amount: "",
    currency: "USD",
    date: "2026-11-20",
    fromId: "",
    notes: "",
    toId: "",
  }
  const maple = suggestion({
    amountMinor: 17334,
    from: avery,
    groupId: "maple",
    to: me,
  })
  const base = {
    draft,
    editing: false,
    group: null,
    groupId: "maple" as string | null,
    manual: false,
    meId: "me",
    people: [me, avery, sam],
    personId: null,
    recorded: null as { fromId: string; toId: string } | null,
    selected: null,
    suggestions: [maple],
    thirdParty: false,
    today: "2026-11-20",
  }

  it("reads the debt, the line and the direction of the draft", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "avery", toId: "me" },
    })

    expect(view.meInvolved).toBe(true)
    expect(view.iPaid).toBe(false)
    expect(view.otherId).toBe("avery")
    expect(view.otherName).toBe("Avery")
    expect(view.balance).toBe(maple)
    expect(view.balanceLine?.afterName).toBe("owes you")
    expect(view.warnings).toEqual({ amount: null, date: null, reverse: null })
  })

  it("starts on I paid when nothing settles", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "me", toId: "sam" },
    })

    expect(view.iPaid).toBe(true)
    expect(view.balance).toBeNull()
    expect(view.formVisible).toBe(false)
  })

  it("keeps both sides of a payment I am not part of", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "avery", toId: "sam" },
    })

    expect(view.meInvolved).toBe(false)
    expect(view.otherId).toBe("")
    expect(view.otherName).toBeNull()
    expect(view.balance).toBeNull()
  })

  it("omits the balance while editing, because the rows already count the payment", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "avery", toId: "me" },
      editing: true,
    })

    expect(view.balance).toBeNull()
    expect(view.balanceLine).toBeNull()
    expect(view.formVisible).toBe(true)
    expect(view.warnings.date).toBeNull()
  })

  it("keeps the future date warning while editing", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, date: "2026-11-21", fromId: "avery", toId: "me" },
      editing: true,
    })

    expect(view.warnings.date).toBe("This date is in the future.")
  })

  it("uses the amount shortcut only while the direction settles", () => {
    const maple = { name: "Maple Street", simplified: false }
    const settling = paymentForm({
      ...base,
      draft: { ...draft, amount: "50", fromId: "avery", toId: "me" },
      group: maple,
    })

    expect(settling.canUseBalance).toBe(true)
    expect(settling.warnings.reverse).toBeNull()

    const reverse = paymentForm({
      ...base,
      draft: { ...draft, amount: "50", fromId: "me", toId: "avery" },
      group: maple,
    })

    expect(reverse.canUseBalance).toBe(false)
    expect(reverse.warnings.reverse).toBe(
      "This payment increases what Avery owes you."
    )
    expect(reverse.warnings.amount).toBeNull()
  })

  it("reports the payer and receiver after the switch flips the sides", () => {
    const picked = {
      ...draft,
      currency: "USD",
      fromId: "avery",
      toId: "me",
    }
    const flipped = paymentForm({
      ...base,
      draft: { ...picked, ...swappedSides(picked) },
    })

    expect(flipped.iPaid).toBe(true)
    expect(flipped.otherId).toBe("avery")
    expect(flipped.canUseBalance).toBe(false)
  })

  it("asks for a counterparty whenever the personal draft has none", () => {
    expect(paymentForm({ ...base, manual: true }).personPickerVisible).toBe(
      true
    )
    expect(
      paymentForm({
        ...base,
        draft: { ...draft, fromId: "me", toId: "avery" },
        manual: true,
      }).personPickerVisible
    ).toBe(true)
    expect(
      paymentForm({
        ...base,
        draft: { ...draft, fromId: "avery", toId: "me" },
        manual: true,
        personId: "avery",
      }).personPickerVisible
    ).toBe(false)
    expect(
      paymentForm({
        ...base,
        draft: { ...draft, fromId: "avery", toId: "me" },
        editing: true,
        personId: "avery",
      }).personPickerVisible
    ).toBe(true)
    expect(
      paymentForm({
        ...base,
        draft: { ...draft, fromId: "me", toId: "avery" },
        manual: true,
        personId: "avery",
        thirdParty: true,
      }).personPickerVisible
    ).toBe(false)
  })

  it("keeps a third-party edit third-party while its people change", () => {
    const recorded = { fromId: "avery", toId: "sam" }
    const thirdParty = (next: typeof draft) =>
      paymentForm({ ...base, draft: next, editing: true, recorded })

    expect(
      thirdParty({ ...draft, fromId: "avery", toId: "sam" }).thirdPartyMode
    ).toBe(true)
    expect(
      thirdParty({ ...draft, fromId: "", toId: "sam" }).thirdPartyMode
    ).toBe(true)
    expect(
      thirdParty({ ...draft, fromId: "avery", toId: "" }).thirdPartyMode
    ).toBe(true)
    expect(thirdParty({ ...draft, fromId: "", toId: "" }).thirdPartyMode).toBe(
      true
    )
  })

  it("keeps the two pickers of a third-party edit, even when I am chosen", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "me", toId: "sam" },
      editing: true,
      recorded: { fromId: "avery", toId: "sam" },
    })

    expect(view.thirdPartyMode).toBe(true)
    expect(view.personPickerVisible).toBe(false)
  })

  it("keeps a personal edit personal", () => {
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "avery", toId: "me" },
      editing: true,
      recorded: { fromId: "avery", toId: "me" },
    })

    expect(view.thirdPartyMode).toBe(false)
    expect(view.personPickerVisible).toBe(true)
  })

  it("names the other person even when they are not in the list", () => {
    const stranger = person("zoe", "Zoe")
    const view = paymentForm({
      ...base,
      draft: { ...draft, fromId: "me", toId: "zoe" },
      people: [me],
      suggestions: [suggestion({ amountMinor: 500, from: me, to: stranger })],
    })

    expect(view.otherName).toBe("Zoe")
    expect(view.balance).toBeNull()
  })

  it("leaves the list unknown without a counterparty", () => {
    const view = paymentForm({ ...base, manual: true })

    expect(view.otherId).toBe("")
    expect(view.balance).toBeNull()
    expect(view.iPaid).toBe(true)
  })
})

describe("pickedPerson", () => {
  const draft = {
    amount: "",
    currency: "USD",
    date: "2026-11-20",
    fromId: "",
    notes: "",
    toId: "",
  }
  const theyOwe = suggestion({ amountMinor: 17334, from: avery, to: me })
  const base = {
    directionPicked: false,
    groupId: null,
    meId: "me",
    personId: "avery",
    suggestions: [theyOwe],
  }

  const saved = (sides: { fromId: string; toId: string }) => {
    const check = validatePaymentDraft(
      { ...draft, ...sides, amount: "10" },
      null,
      "me"
    )
    return check.ok
      ? { from: check.body.from_person_id, to: check.body.to_person_id }
      : { message: check.message }
  }

  it("settles the side the picked person's debt runs", () => {
    expect(saved(pickedPerson({ ...base, draft }))).toEqual({
      from: "avery",
      to: "me",
    })
    expect(
      saved(
        pickedPerson({
          ...base,
          draft,
          suggestions: [suggestion({ amountMinor: 900, from: me, to: avery })],
        })
      )
    ).toEqual({ from: "me", to: "avery" })
  })

  it("replaces only the other side of a recorded payment", () => {
    const incoming = pickedPerson({
      ...base,
      draft: { ...draft, fromId: "avery", toId: "me" },
      editing: true,
      personId: "sam",
    })
    expect(saved(incoming)).toEqual({ from: "sam", to: "me" })

    const outgoing = pickedPerson({
      ...base,
      editing: true,
      draft: { ...draft, fromId: "me", toId: "avery" },
      personId: "sam",
    })
    expect(saved(outgoing)).toEqual({ from: "me", to: "sam" })
  })

  it("keeps the recorded direction after a flip while editing", () => {
    const flipped = pickedPerson({
      ...base,
      directionPicked: true,
      draft: { ...draft, fromId: "me", toId: "avery" },
      editing: true,
      personId: "sam",
    })

    expect(saved(flipped)).toEqual({ from: "me", to: "sam" })
  })

  it("keeps the signed-in side when the other person is cleared and picked again", () => {
    const incomingCleared = pickedPerson({
      ...base,
      draft: { ...draft, fromId: "avery", toId: "me" },
      editing: true,
      personId: "",
    })
    expect(incomingCleared).toEqual({ fromId: "", toId: "me" })
    expect(
      saved(
        pickedPerson({
          ...base,
          draft: { ...draft, ...incomingCleared },
          editing: true,
          personId: "sam",
        })
      )
    ).toEqual({ from: "sam", to: "me" })

    const outgoingCleared = pickedPerson({
      ...base,
      draft: { ...draft, fromId: "me", toId: "avery" },
      editing: true,
      personId: "",
    })
    expect(outgoingCleared).toEqual({ fromId: "me", toId: "" })
    expect(
      saved(
        pickedPerson({
          ...base,
          draft: { ...draft, ...outgoingCleared },
          editing: true,
          personId: "sam",
        })
      )
    ).toEqual({ from: "me", to: "sam" })
  })

  it("keeps the flipped side when the other person is cleared and picked again", () => {
    const flipped = swappedSides({ ...draft, fromId: "avery", toId: "me" })
    const cleared = pickedPerson({
      ...base,
      directionPicked: true,
      draft: { ...draft, ...flipped },
      editing: true,
      personId: "",
    })
    expect(cleared).toEqual({ fromId: "me", toId: "" })
    expect(
      saved(
        pickedPerson({
          ...base,
          directionPicked: true,
          draft: { ...draft, ...cleared },
          editing: true,
          personId: "sam",
        })
      )
    ).toEqual({ from: "me", to: "sam" })
  })

  it("keeps the settling default for a new payment, cleared or not", () => {
    expect(
      saved(
        pickedPerson({
          ...base,
          draft: { ...draft, fromId: "me", toId: "" },
          personId: "avery",
        })
      )
    ).toEqual({ from: "avery", to: "me" })
  })

  it("keeps a flip the user made while picking someone else", () => {
    expect(
      saved(
        pickedPerson({
          ...base,
          directionPicked: true,
          draft: { ...draft, fromId: "", toId: "me" },
          personId: "sam",
        })
      )
    ).toEqual({ from: "sam", to: "me" })
    expect(
      saved(
        pickedPerson({
          ...base,
          directionPicked: true,
          draft: { ...draft, fromId: "me", toId: "avery" },
          personId: "sam",
        })
      )
    ).toEqual({ from: "me", to: "sam" })
  })
})

describe("draft constructors", () => {
  const today = "2026-11-20"

  it("turns a suggestion into a complete draft and its baseline", () => {
    const committed = suggestionDraft({
      fallbackGroupId: null,
      suggestion: suggestion({
        amountMinor: 38621,
        from: me,
        groupId: "sunday",
        to: sam,
      }),
      today,
    })

    expect(committed.draft).toEqual({
      amount: "386.21",
      currency: "USD",
      date: today,
      fromId: "me",
      notes: "",
      toId: "sam",
    })
    expect(committed.groupId).toBe("sunday")
    expect(committed.baseline).toBe(draftKey(committed.draft, "sunday"))
  })

  it("starts a manual payment on the settling side of the scoped person", () => {
    const committed = manualDraft({
      groupCurrency: "EUR",
      groupId: "lisbon",
      meId: "me",
      myCurrency: "USD",
      personId: "avery",
      suggestions: [
        suggestion({
          amountMinor: 12773,
          currency: "EUR",
          from: avery,
          groupId: "lisbon",
          to: me,
        }),
      ],
      today,
    })

    expect(committed.draft).toEqual({
      amount: "",
      currency: "EUR",
      date: today,
      fromId: "avery",
      notes: "",
      toId: "me",
    })
    expect(committed.groupId).toBe("lisbon")
    expect(committed.baseline).toBe(draftKey(committed.draft, "lisbon"))
  })

  it("falls back to my currency when the group is not known", () => {
    const committed = manualDraft({
      groupCurrency: null,
      groupId: "gone",
      meId: "me",
      myCurrency: "CAD",
      personId: null,
      suggestions: [],
      today,
    })

    expect(committed.draft.currency).toBe("CAD")
    expect(committed.draft.fromId).toBe("me")
    expect(committed.draft.toId).toBe("")
    expect(committed.groupId).toBe("gone")
  })

  it("rebuilds a recorded payment with its parties, currency and group", () => {
    const committed = editDraft(
      {
        currency: "EUR",
        date: "2026-10-01",
        group_id: "lisbon",
        notes: "Train",
        payers: [{ person: avery }],
        shares: [{ person: me }],
        total_minor: 12773,
      },
      null
    )

    expect(committed.draft).toEqual({
      amount: "127.73",
      currency: "EUR",
      date: "2026-10-01",
      fromId: "avery",
      notes: "Train",
      toId: "me",
    })
    expect(committed.groupId).toBe("lisbon")
    expect(committed.baseline).toBe(draftKey(committed.draft, "lisbon"))
  })

  it("opens on an empty draft the dialog starts with", () => {
    const committed = blankDraft({ groupId: null, today })

    expect(committed.draft.amount).toBe("")
    expect(committed.draft.fromId).toBe("")
    expect(committed.baseline).toBe(draftKey(committed.draft, null))
  })
})

describe("thirdPartyToggle", () => {
  const draft = {
    amount: "23",
    currency: "USD",
    date: "2026-11-20",
    fromId: "me",
    notes: "",
    toId: "avery",
  }
  const base = {
    directionPicked: false,
    draft,
    groupId: "maple",
    meId: "me",
    personId: "avery",
    personal: null,
    suggestions: [],
    thirdParty: false,
  }

  it("keeps my parties and direction while someone else paid", () => {
    const step = thirdPartyToggle(base)
    expect(step.thirdParty).toBe(true)
    expect(step.fromId).toBe("me")
    expect(step.toId).toBe("avery")

    const back = thirdPartyToggle({
      ...base,
      directionPicked: step.directionPicked,
      draft: { ...draft, fromId: step.fromId, toId: step.toId },
      personal: step.personal,
      thirdParty: true,
    })
    expect(back).toEqual({
      directionPicked: false,
      fromId: "me",
      personal: null,
      thirdParty: false,
      toId: "avery",
    })
  })

  it("gives the personal counterparty and direction back", () => {
    const step = thirdPartyToggle({
      ...base,
      directionPicked: true,
      personal: { directionPicked: true, fromId: "avery", toId: "me" },
      thirdParty: true,
    })

    expect(step).toEqual({
      directionPicked: true,
      fromId: "avery",
      personal: null,
      thirdParty: false,
      toId: "me",
    })
  })

  it("rebuilds from the scoped person without a personal draft", () => {
    const step = thirdPartyToggle({
      ...base,
      draft: { ...draft, fromId: "sam", toId: "blair" },
      suggestions: [suggestion({ amountMinor: 500, from: me, to: avery })],
      thirdParty: true,
    })

    expect(step).toEqual({
      directionPicked: false,
      fromId: "me",
      personal: null,
      thirdParty: false,
      toId: "avery",
    })
    expect(
      paymentForm({
        draft: { ...draft, fromId: step.fromId, toId: step.toId },
        editing: false,
        group: null,
        groupId: "maple",
        manual: true,
        meId: "me",
        people: [me, avery],
        personId: "avery",
        recorded: null,
        selected: null,
        suggestions: [],
        thirdParty: step.thirdParty,
        today: "2026-11-20",
      }).otherId
    ).toBe("avery")
  })

  it("leaves the counterparty open when no person is scoped", () => {
    const step = thirdPartyToggle({
      ...base,
      draft: { ...draft, fromId: "sam", toId: "blair" },
      personId: null,
      thirdParty: true,
    })

    expect(step).toEqual({
      directionPicked: false,
      fromId: "me",
      personal: null,
      thirdParty: false,
      toId: "",
    })
  })
})

describe("isDraftDirty", () => {
  const draft = {
    amount: "10",
    currency: "USD",
    date: "2026-11-20",
    fromId: "me",
    notes: "",
    toId: "avery",
  }

  it("stays clean until a field or the group changes", () => {
    const snapshot = draftKey(draft, null)

    expect(isDraftDirty(snapshot, draft, null)).toBe(false)
    expect(isDraftDirty(snapshot, { ...draft, amount: "11" }, null)).toBe(true)
    expect(isDraftDirty(snapshot, draft, "maple")).toBe(true)
    expect(isDraftDirty(null, draft, null)).toBe(false)
  })

  it("sees a field the draft gains later", () => {
    const withReference: typeof draft & { reference: string } = {
      ...draft,
      reference: "rent",
    }
    const snapshot = draftKey(draft, null)

    expect(isDraftDirty(snapshot, withReference, null)).toBe(true)
    expect(isDraftDirty(draftKey(withReference, null), draft, null)).toBe(true)
  })
})

describe("recordedForPayment", () => {
  const base = {
    currency: "USD",
    group: null,
    groupId: null,
    iPaid: true,
    meId: "me",
    otherId: "sam",
    otherName: "Sam",
    paymentMinor: 10000,
    personal: true,
    suggestions: [suggestion({ amountMinor: 38621, from: me, to: sam })],
  }

  it("names my net in a simplified group", () => {
    expect(
      recordedForPayment({
        ...base,
        group: { name: "Trip", simplified: true },
        groupId: "trip",
        otherId: "avery",
        otherName: "Avery",
        paymentMinor: 2000,
        suggestions: [
          suggestion({
            amountMinor: 1000,
            from: me,
            groupId: "trip",
            to: avery,
          }),
          suggestion({
            amountMinor: 2000,
            from: me,
            groupId: "trip",
            to: blair,
          }),
        ],
      })
    ).toEqual({
      amount: "$10.00",
      prefix: "Recorded \u00b7 You owe ",
      suffix: " in Trip now",
    })
  })

  it("uses the saved third-party sender, recipient, amount and currency", () => {
    const savedPayment = {
      currency: "JPY",
      payers: [{ paid_minor: 321, person: person("alex", "Alex Chen") }],
      shares: [
        {
          owed_minor: 321,
          person: person("audit", "Registered Audit"),
          value: "",
        },
      ],
      total_minor: 321,
    }
    const input = { ...base, personal: false, suggestions: null, savedPayment }

    expect(recordedForPayment(input)).toEqual({
      amount: "¥321",
      prefix: "Recorded · Alex Chen paid Registered Audit ",
      suffix: "",
    })
  })

  it("falls back to plain recorded for an incomplete third-party payment", () => {
    const input = { ...base, personal: false }
    const fallback = { amount: null, prefix: "Recorded", suffix: "" }

    expect(recordedForPayment(input)).toEqual(fallback)
    const savedPayment = {
      currency: "JPY",
      total_minor: 321,
      payers: [{ paid_minor: 321, person: person("alex", "Alex Chen") }],
      shares: null,
    }
    const incomplete = { ...input, savedPayment }
    expect(recordedForPayment(incomplete)).toEqual(fallback)
  })

  it("says a plain recorded while the rows are unknown", () => {
    expect(recordedForPayment({ ...base, suggestions: null })).toEqual({
      amount: null,
      prefix: "Recorded",
      suffix: "",
    })
  })

  it("does not name a group it could not load", () => {
    expect(
      recordedForPayment({
        ...base,
        group: null,
        groupId: "trip",
      })
    ).toEqual({ amount: null, prefix: "Recorded", suffix: "" })
  })
})

describe("paymentProjection", () => {
  const input = {
    currency: "USD",
    group: null,
    groupId: null,
    iPaid: true,
    meId: "me",
    otherId: "sam",
    otherName: "Sam Rivera",
    paymentMinor: 1500,
    personal: true,
    suggestions: [],
  }

  it("projects a manual payment in its own currency and scope", () => {
    expect(paymentProjection(input)).toEqual({
      amount: "$15.00",
      prefix: "After recording, Sam Rivera will owe you ",
      suffix: " USD.",
    })
    expect(paymentProjection({ ...input, iPaid: false })?.prefix).toBe(
      "After recording, you will owe Sam Rivera "
    )
  })

  it("omits projections when balance data or personal scope is unavailable", () => {
    expect(paymentProjection({ ...input, suggestions: null })).toBeNull()
    expect(paymentProjection({ ...input, groupId: "trip" })).toBeNull()
    expect(paymentProjection({ ...input, personal: false })).toBeNull()
  })
})

import { describe, expect, it } from "vitest"

import {
  canRemoveMember,
  type MemberBalancePart,
  memberBalanceParts,
  memberSettleTarget,
} from "./member-balance"

const zoe = { id: "zoe", name: "Zoe" }
const me = { id: "me", name: "Alex" }
const text = (value: string): MemberBalancePart => ({ type: "text", value })
const money = (
  amountMinor: number,
  currency: string,
  tone: "muted" | "owe" | "owed"
): MemberBalancePart => ({ amountMinor, currency, tone, type: "money" })

describe("memberBalanceParts", () => {
  it("says a settled member is settled up in the group", () => {
    expect(memberBalanceParts(zoe, [], me.id)).toEqual([
      text("Settled up in this group."),
    ])
    expect(
      memberBalanceParts(zoe, [{ amount_minor: 0, currency: "EUR" }], me.id)
    ).toEqual([text("Settled up in this group.")])
    expect(memberBalanceParts(me, null, me.id)).toEqual([])
    expect(memberBalanceParts(me, undefined, me.id)).toEqual([])
  })

  it("says who is owed and who owes, money muted for other people", () => {
    expect(
      memberBalanceParts(zoe, [{ amount_minor: 2000, currency: "EUR" }], me.id)
    ).toEqual([text("Zoe is owed "), money(2000, "EUR", "muted"), text(".")])
    expect(
      memberBalanceParts(zoe, [{ amount_minor: -2000, currency: "EUR" }], me.id)
    ).toEqual([text("Zoe owes "), money(2000, "EUR", "muted"), text(".")])
  })

  it("speaks as you for my own row, with my money tones", () => {
    expect(
      memberBalanceParts(me, [{ amount_minor: -4500, currency: "USD" }], me.id)
    ).toEqual([text("You owe "), money(4500, "USD", "owe"), text(".")])
    expect(
      memberBalanceParts(me, [{ amount_minor: 4500, currency: "USD" }], me.id)
    ).toEqual([text("You are owed "), money(4500, "USD", "owed"), text(".")])
  })

  it("joins several currencies with and, grouped by direction", () => {
    expect(
      memberBalanceParts(
        zoe,
        [
          { amount_minor: 2000, currency: "EUR" },
          { amount_minor: -500, currency: "USD" },
          { amount_minor: 300, currency: "GBP" },
        ],
        me.id
      )
    ).toEqual([
      text("Zoe is owed "),
      money(2000, "EUR", "muted"),
      text(" and "),
      money(300, "GBP", "muted"),
      text(", and owes "),
      money(500, "USD", "muted"),
      text("."),
    ])
  })
})

describe("canRemoveMember", () => {
  it("allows removal only for a confirmed zero row in every currency", () => {
    expect(canRemoveMember([])).toBe(true)
    expect(canRemoveMember([{ amount_minor: 0, currency: "USD" }])).toBe(true)
    expect(canRemoveMember([{ amount_minor: 1, currency: "USD" }])).toBe(false)
    expect(
      canRemoveMember([
        { amount_minor: 0, currency: "USD" },
        { amount_minor: -1, currency: "EUR" },
      ])
    ).toBe(false)
  })

  it("refuses when the balances row is unknown", () => {
    expect(canRemoveMember(null)).toBe(false)
    expect(canRemoveMember(undefined)).toBe(false)
  })
})

describe("memberSettleTarget", () => {
  const debts = [
    { from: { id: "me" }, to: { id: "zoe" } },
    { from: { id: "zoe" }, to: { id: "amy" } },
  ]

  it("opens settle up with the person when a debt involves me", () => {
    expect(memberSettleTarget({ debts, meId: "me", memberId: "zoe" })).toEqual({
      kind: "person",
    })
  })

  it("opens my own settle up for my row", () => {
    expect(memberSettleTarget({ debts, meId: "me", memberId: "me" })).toEqual({
      kind: "mine",
    })
  })

  it("opens the balances list for third-party debts", () => {
    expect(memberSettleTarget({ debts, meId: "me", memberId: "amy" })).toEqual({
      kind: "balances",
    })
    expect(
      memberSettleTarget({ debts: null, meId: "me", memberId: "zoe" })
    ).toEqual({ kind: "balances" })
  })
})

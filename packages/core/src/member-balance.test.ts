import { describe, expect, it } from "vitest"
import { canRemoveMember, memberBalanceLine } from "./member-balance"

const zoe = { id: "zoe", name: "Zoe" }
const me = { id: "me", name: "Alex" }

describe("memberBalanceLine", () => {
  it("says a settled member is settled up in the group", () => {
    expect(memberBalanceLine(zoe, [], me.id)).toBe("Settled up in this group.")
    expect(
      memberBalanceLine(zoe, [{ amount_minor: 0, currency: "EUR" }], me.id)
    ).toBe("Settled up in this group.")
    expect(memberBalanceLine(me, null, me.id)).toBe("Settled up in this group.")
  })

  it("says who is owed and who owes, in plain amounts", () => {
    expect(
      memberBalanceLine(zoe, [{ amount_minor: 2000, currency: "EUR" }], me.id)
    ).toBe("Zoe is owed €20.00.")
    expect(
      memberBalanceLine(zoe, [{ amount_minor: -2000, currency: "EUR" }], me.id)
    ).toBe("Zoe owes €20.00.")
  })

  it("speaks as you for my own row", () => {
    expect(
      memberBalanceLine(me, [{ amount_minor: -4500, currency: "USD" }], me.id)
    ).toBe("You owe $45.00.")
    expect(
      memberBalanceLine(me, [{ amount_minor: 4500, currency: "USD" }], me.id)
    ).toBe("You are owed $45.00.")
  })

  it("joins several currencies with and, grouped by direction", () => {
    expect(
      memberBalanceLine(
        zoe,
        [
          { amount_minor: 2000, currency: "EUR" },
          { amount_minor: -500, currency: "USD" },
          { amount_minor: 300, currency: "GBP" },
        ],
        me.id
      )
    ).toBe("Zoe is owed €20.00 and £3.00 and owes $5.00.")
  })
})

describe("canRemoveMember", () => {
  it("allows removal only at zero in every currency", () => {
    expect(canRemoveMember([])).toBe(true)
    expect(canRemoveMember(null)).toBe(true)
    expect(canRemoveMember([{ amount_minor: 0, currency: "USD" }])).toBe(true)
    expect(canRemoveMember([{ amount_minor: 1, currency: "USD" }])).toBe(false)
    expect(
      canRemoveMember([
        { amount_minor: 0, currency: "USD" },
        { amount_minor: -1, currency: "EUR" },
      ])
    ).toBe(false)
  })
})

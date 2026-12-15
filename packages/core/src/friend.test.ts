import { describe, expect, it } from "vitest"
import {
  friendBalanceClaims,
  friendBalanceDirection,
  friendBalanceLines,
  friendOwesMe,
  friendRemindAmounts,
  friendRemindLabel,
  friendShortName,
  outstandingBalances,
} from "./friend"
import type { FriendBalanceResponseBody } from "./generated/model"

const person = {
  avatar_url: "",
  email: null,
  id: "01a2170c-a600-7820-9233-aa834afaa0f4",
  is_deleted: false,
  is_placeholder: false,
  name: "Sam Rivera",
}

const body = (
  overrides: Partial<FriendBalanceResponseBody>
): FriendBalanceResponseBody => ({
  balances: [],
  direct: [],
  groups: [],
  person,
  ...overrides,
})

describe("outstandingBalances", () => {
  it("drops zero balances in every currency", () => {
    expect(
      outstandingBalances([
        { amount_minor: 0, currency: "USD" },
        { amount_minor: 1200, currency: "EUR" },
      ])
    ).toEqual([{ amount_minor: 1200, currency: "EUR" }])
    expect(outstandingBalances(null)).toEqual([])
  })
})

describe("friendBalanceClaims", () => {
  it("puts what they owe me before what I owe them", () => {
    expect(
      friendBalanceClaims([
        { amount_minor: -78031, currency: "USD" },
        { amount_minor: 0, currency: "JPY" },
        { amount_minor: 12773, currency: "EUR" },
      ])
    ).toEqual([
      { amountMinor: 12773, currency: "EUR", direction: "owed" },
      { amountMinor: -78031, currency: "USD", direction: "owe" },
    ])
  })

  it("has no claims when everything is settled", () => {
    expect(friendBalanceClaims([{ amount_minor: 0, currency: "USD" }])).toEqual(
      []
    )
  })
})

describe("friendBalanceDirection", () => {
  it("groups by owed, owe, or settled without netting currencies", () => {
    expect(
      friendBalanceDirection([
        { amount_minor: -78031, currency: "USD" },
        { amount_minor: 12773, currency: "EUR" },
      ])
    ).toBe("owed")
    expect(friendOwesMe([{ amount_minor: 12773, currency: "EUR" }])).toBe(true)
    expect(
      friendBalanceDirection([{ amount_minor: -1, currency: "USD" }])
    ).toBe("owe")
    expect(friendBalanceDirection([{ amount_minor: 0, currency: "USD" }])).toBe(
      "settled"
    )
    expect(friendOwesMe(null)).toBe(false)
  })
})

describe("friendRemindLabel", () => {
  it("names only what they owe me, in every currency they owe", () => {
    expect(
      friendRemindAmounts([
        { amount_minor: -78031, currency: "USD" },
        { amount_minor: 4500, currency: "USD" },
        { amount_minor: 2000, currency: "EUR" },
      ])
    ).toEqual([
      { amountMinor: 4500, currency: "USD" },
      { amountMinor: 2000, currency: "EUR" },
    ])
    expect(
      friendRemindLabel("Sam", [
        { amount_minor: 4500, currency: "USD" },
        { amount_minor: 2000, currency: "EUR" },
      ])
    ).toBe("Remind Sam about $45.00 and \u20AC20.00")
    expect(
      friendRemindLabel("Sam", [{ amount_minor: 4500, currency: "USD" }])
    ).toBe("Remind Sam about $45.00")
  })

  it("has no label when they owe nothing", () => {
    expect(
      friendRemindLabel("Sam", [{ amount_minor: -100, currency: "USD" }])
    ).toBeNull()
    expect(friendRemindLabel("Sam", [])).toBeNull()
    expect(friendRemindAmounts(null)).toEqual([])
  })
})

describe("friendBalanceLines", () => {
  it("lists groups with money in them and the direct line", () => {
    const lines = friendBalanceLines(
      body({
        direct: [{ amount_minor: -500, currency: "USD" }],
        groups: [
          {
            balances: [{ amount_minor: 154500, currency: "USD" }],
            group_id: "g1",
            group_name: "Lisbon trip",
          },
          {
            balances: [{ amount_minor: 0, currency: "USD" }],
            group_id: "g2",
            group_name: "Maple Street",
          },
        ],
      })
    )

    expect(
      lines.map((line) => [line.groupId, line.groupName, line.balances])
    ).toEqual([
      ["g1", "Lisbon trip", [{ amount_minor: 154500, currency: "USD" }]],
      [null, null, [{ amount_minor: -500, currency: "USD" }]],
    ])
  })

  it("has no lines when everything is settled", () => {
    expect(
      friendBalanceLines(
        body({
          direct: [{ amount_minor: 0, currency: "USD" }],
          groups: [
            {
              balances: [{ amount_minor: 0, currency: "USD" }],
              group_id: "g1",
              group_name: "Lisbon trip",
            },
          ],
        })
      )
    ).toEqual([])
  })
})

describe("friendShortName", () => {
  it("shortens a name to its first word in a sentence", () => {
    expect(friendShortName({ is_deleted: false, name: "Alex Rivera" })).toBe(
      "Alex"
    )
  })

  it("keeps the whole name of a deleted person in a sentence", () => {
    expect(friendShortName({ is_deleted: true, name: "Deleted user" })).toBe(
      "Deleted user"
    )
  })
})

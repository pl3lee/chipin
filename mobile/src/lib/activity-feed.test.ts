import { describe, expect, it } from "vitest"

import type { ActivityBody, Person } from "@/generated/api/model"

import { activityEffect, describeActivity } from "./activity"
import { activityTarget, unreadActivityIds } from "./activity-feed"

const person = (id: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name: id,
})

const activity = (overrides: Partial<ActivityBody> = {}): ActivityBody => ({
  actor: person("me"),
  created_at: "2026-11-26T10:00:00Z",
  expense_id: null,
  group_id: null,
  group_name: "",
  id: "a1",
  kind: "expense_created",
  my_effect_minor: 0,
  payload: {},
  read: false,
  via_agent: false,
  ...overrides,
})

describe("unreadActivityIds", () => {
  it("collects only unread ids", () => {
    expect(
      unreadActivityIds([
        activity({ id: "a1", read: false }),
        activity({ id: "a2", read: true }),
        activity({ id: "a3", read: false }),
      ])
    ).toEqual(["a1", "a3"])
  })
})

describe("activityTarget", () => {
  it("opens the expense when the activity has one", () => {
    expect(
      activityTarget(activity({ expense_id: "e1", group_id: "g1" }), "me")
    ).toEqual({ id: "e1", kind: "expense" })
  })

  it("falls back to the group", () => {
    expect(activityTarget(activity({ group_id: "g1" }), "me")).toEqual({
      id: "g1",
      kind: "group",
    })
  })

  it("opens the other person when there is no expense or group", () => {
    expect(
      activityTarget(
        activity({ payload: { subject_person: person("p1") } }),
        "me"
      )
    ).toEqual({ id: "p1", kind: "friend" })
    expect(activityTarget(activity({ actor: person("p2") }), "me")).toEqual({
      id: "p2",
      kind: "friend",
    })
  })

  it("has nowhere to go for my own actions", () => {
    expect(
      activityTarget(
        activity({ payload: { subject_person: person("me") } }),
        "me"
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
          activity({ expense_id: "e1", group_id: "g1", kind }),
          "me"
        )
      ).toEqual({ id: "e1", kind: "conversion" })
    }
  })
})

describe("conversion activity copy", () => {
  const sentence = (activity: ActivityBody) =>
    describeActivity(activity, "me")
      .map((segment) => segment.text)
      .join("")

  const conversion = (kind: string, groupName: string): ActivityBody =>
    activity({
      actor: person("Billy"),
      expense_id: "e1",
      group_id: groupName === "" ? null : "g1",
      group_name: groupName,
      kind,
      my_effect_minor: -1833,
      payload: { currency: "CAD", expense_description: "Converted to CAD" },
    })

  it("names the conversion, the balances it moved and the currency", () => {
    expect(sentence(conversion("currency_converted", "Lisbon trip"))).toBe(
      "Billy converted Lisbon trip balances to CAD"
    )
  })

  it("says a conversion was undone", () => {
    expect(sentence(conversion("conversion_deleted", "Lisbon trip"))).toBe(
      "Billy undid the conversion of Lisbon trip balances to CAD"
    )
  })

  it("says a conversion was restored", () => {
    expect(sentence(conversion("conversion_restored", "Lisbon trip"))).toBe(
      "Billy restored the conversion of Lisbon trip balances to CAD"
    )
  })

  it("names a direct balance when no group is involved", () => {
    expect(sentence(conversion("conversion_deleted", ""))).toBe(
      "Billy undid the conversion of the direct balance to CAD"
    )
  })

  it("never reports a lending or borrowing effect for a conversion", () => {
    for (const kind of [
      "currency_converted",
      "conversion_deleted",
      "conversion_restored",
    ]) {
      expect(activityEffect(conversion(kind, "Lisbon trip"), "USD")).toBeNull()
    }
  })
})
describe("activityEffect tones", () => {
  const moved = (kind: string, amountMinor: number): ActivityBody =>
    activity({
      kind,
      my_effect_minor: amountMinor,
      payload: { currency: "USD" },
    })

  it("leaves a payment on the muted tone, as a payment row does", () => {
    expect(activityEffect(moved("payment_recorded", 12000), "USD")).toEqual({
      amountMinor: 12000,
      currency: "USD",
      label: "you paid",
      tone: "muted",
    })
    expect(activityEffect(moved("payment_updated", -12000), "USD")).toEqual({
      amountMinor: 12000,
      currency: "USD",
      label: "you received",
      tone: "muted",
    })
  })

  it("colors an expense effect by what I owe or am owed", () => {
    expect(activityEffect(moved("expense_created", 5000), "USD")).toEqual({
      amountMinor: 5000,
      currency: "USD",
      label: "you lent",
      tone: "owed",
    })
    expect(activityEffect(moved("expense_created", -5000), "USD")).toEqual({
      amountMinor: 5000,
      currency: "USD",
      label: "you borrowed",
      tone: "owe",
    })
  })
})

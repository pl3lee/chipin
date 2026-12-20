import type { ActivityBody, Person } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import {
  activityDayKey,
  activityDayLabel,
  activityPaymentParties,
  activityTimeLabel,
  groupActivitiesByDay,
  targetPath,
  unreadActivityIds,
} from "./activity"

const samId = "01a21730-18ca-7bbb-8b16-a1190458f744"

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const sam = person(samId, "Sam Rivera")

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

describe("targetPath", () => {
  it("routes a group target to the group page", () => {
    expect(targetPath({ id: "g1", kind: "group" })).toBe("/app/groups/g1")
  })

  it("routes a friend target to the friend page", () => {
    expect(targetPath({ id: "p1", kind: "friend" })).toBe("/app/friends/p1")
  })

  it("routes an expense target to the expense sheet", () => {
    expect(targetPath({ id: "e1", kind: "expense" })).toBe("?expense=e1")
  })

  it("passes a comments destination without using the comment text", () => {
    const comment = activity("comment_added", {
      id: "a1",
      expense_id: "e1",
      payload: { comment_body: "A private comment" },
    })
    expect(targetPath({ id: "e1", kind: "expense" }, comment)).toBe(
      "?expense=e1&section=comments&activity=a1"
    )
  })

  it("routes a conversion target to the expense sheet", () => {
    expect(targetPath({ id: "e1", kind: "conversion" })).toBe("?expense=e1")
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

describe("payment parties in the feed", () => {
  it("uses the payment's parties independently of who recorded it", () => {
    const payer = person("payer", "Alex Chen")
    const recipient = person("recipient", "Priya Nair")
    const event = activity("payment_recorded", {
      expense_id: "payment",
      subject_expense: { currency: "USD", kind: "payment", total_minor: 100 },
    })
    const payment = {
      deleted_at: null,
      id: "payment",
      kind: "payment",
      payers: [{ person: payer }],
      shares: [{ person: recipient }],
    }
    expect(activityPaymentParties(payment, "payer", event)).toEqual({
      payer: "You",
      recipient: "Priya Nair",
    })
    expect(activityPaymentParties(payment, "recipient", event)).toEqual({
      payer: "Alex Chen",
      recipient: "you",
    })
    expect(
      activityPaymentParties({ ...payment, shares: [] }, "payer", event)
    ).toBeNull()
    expect(
      activityPaymentParties({ ...payment, id: "different" }, "payer", event)
    ).toBeNull()
    expect(
      activityPaymentParties(
        { ...payment, deleted_at: "2026-11-26T15:31:00.000Z" },
        "payer",
        event
      )
    ).toBeNull()
  })
})

import { describe, expect, it } from "vitest"

import type { ActivityBody, Person } from "@/generated/api/model"

import { activityTarget, unreadActivityIds } from "./activity-feed"

const person = (id: string): Person => ({
  avatar_url: "",
  email: null,
  id,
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
})

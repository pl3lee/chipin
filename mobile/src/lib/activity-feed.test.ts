import type { ActivityBody, Person } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import { cachedCommentActivity, unreadActivityIds } from "./activity-feed"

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

describe("cachedCommentActivity", () => {
  const event = activity({
    expense_id: "expense",
    id: "comment-event",
    kind: "comment_added",
  })
  const feeds = [
    undefined,
    { pages: [{ data: { activities: [activity()] } }] },
    {
      pages: [{ data: { activities: [] } }, { data: { activities: [event] } }],
    },
  ]

  it("finds an event on a later cached page, including another filter", () => {
    expect(cachedCommentActivity(feeds, "comment-event", "expense")).toBe(event)
  })

  it("ignores a cold cache, unrelated expense, and non-comment event", () => {
    expect(
      cachedCommentActivity([], "comment-event", "expense")
    ).toBeUndefined()
    expect(
      cachedCommentActivity(feeds, "comment-event", "other")
    ).toBeUndefined()
    expect(cachedCommentActivity(feeds, "a1", "expense")).toBeUndefined()
  })
})

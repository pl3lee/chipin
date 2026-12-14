import type { ActivityBody, Person } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import { unreadActivityIds } from "./activity-feed"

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
  subject_expense: null as unknown as ActivityBody["subject_expense"],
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

import type { GroupBody } from "@chipin/core/generated/model"
import { describe, expect, it } from "vitest"

import { buildShellData, toShellGroups, toShellMe } from "./shell-data"

const group = (id: string, name: string): GroupBody => ({
  archived_at: null,
  created_at: "2026-11-01T10:00:00Z",
  default_currency: "USD",
  id,
  invite_url: "/join/token",
  kind: "trip",
  members: [],
  name,
  simplify_debts: true,
})

describe("toShellGroups", () => {
  it("keeps only the id and name of each group", () => {
    expect(toShellGroups([group("g1", "Lisbon trip")])).toEqual([
      { id: "g1", name: "Lisbon trip" },
    ])
  })
})

describe("buildShellData", () => {
  it("assembles the shell from the groups, me and unread count", () => {
    const shell = buildShellData({
      groups: [group("g1", "Lisbon trip"), group("g2", "Maple Street")],
      me: toShellMe({
        avatar_url: "/people/me/avatar",
        default_currency: "USD",
        email: "dev@chipin.local",
        id: "me",
        is_deleted: false,
        is_placeholder: false,
        name: "Dev User",
        needs_onboarding: false,
      }),
      unreadCount: 3,
    })

    expect(shell.groups.map((entry) => entry.name)).toEqual([
      "Lisbon trip",
      "Maple Street",
    ])
    expect(shell.me.name).toBe("Dev User")
    expect(shell.me.avatarUrl).toBe("/people/me/avatar")
    expect(shell.unreadCount).toBe(3)
  })
})

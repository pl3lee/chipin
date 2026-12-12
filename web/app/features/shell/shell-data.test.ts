import { describe, expect, it } from "vitest"

import type { GroupBody } from "~/generated/api/model"

import type { CurrentPerson } from "~/lib/current-person"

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

describe("toShellMe", () => {
  it("keeps the four fields the shell renders", () => {
    const me: CurrentPerson = {
      avatar_url: "/people/me/avatar",
      default_currency: "USD",
      email: "dev@chipin.local",
      id: "me",
      is_deleted: false,
      is_placeholder: false,
      name: "Dev User",
      needs_onboarding: false,
    }

    expect(toShellMe(me)).toEqual({
      defaultCurrency: "USD",
      email: "dev@chipin.local",
      id: "me",
      name: "Dev User",
    })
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
    expect(shell.unreadCount).toBe(3)
  })
})

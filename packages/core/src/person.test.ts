import { describe, expect, it } from "vitest"

import type { Expense, Person } from "./generated/model"
import {
  canRemind,
  displayName,
  expensePeople,
  isSignInMethodsUnavailable,
  midSentenceName,
  personAccessibleName,
} from "./person"

const meId = "01a21730-18ca-7bbb-8b16-a1190458f744"

describe("canRemind", () => {
  it("allows active people and excludes deleted people", () => {
    expect(canRemind({ is_deleted: false })).toBe(true)
    expect(canRemind({ is_deleted: true })).toBe(false)
  })
})

describe("isSignInMethodsUnavailable", () => {
  it("hides sign-in methods from the App Review person", () => {
    expect(
      isSignInMethodsUnavailable({
        data: { detail: "refused", key: "not_available" },
        status: 403,
      })
    ).toBe(true)
  })

  it("keeps sign-in methods for any other failure", () => {
    expect(
      isSignInMethodsUnavailable({
        data: { detail: "refused", key: "last_sign_in_method" },
        status: 409,
      })
    ).toBe(false)
    expect(isSignInMethodsUnavailable(new Error("offline"))).toBe(false)
  })
})

describe("personAccessibleName", () => {
  it("marks a placeholder as not signed up yet", () => {
    expect(
      personAccessibleName({ is_placeholder: true, name: " Noor Haddad " })
    ).toBe("Noor Haddad, not signed up yet")
  })

  it("leaves a signed-up person plain", () => {
    expect(
      personAccessibleName({ is_placeholder: false, name: "Noor Haddad" })
    ).toBe("Noor Haddad")
  })
})

describe("displayName", () => {
  it("says You for the signed-in person", () => {
    expect(displayName({ id: meId, name: "Dev User" }, meId)).toBe("You")
  })

  it("keeps other people's names", () => {
    expect(displayName({ id: "other", name: "Alex Chen" }, meId)).toBe(
      "Alex Chen"
    )
  })

  it("falls back when the person is missing or unnamed", () => {
    expect(displayName(null, meId)).toBe("Someone")
    expect(displayName(undefined, meId, "someone")).toBe("someone")
    expect(displayName({ id: "other", name: "  " }, meId)).toBe("Someone")
  })
})

describe("midSentenceName", () => {
  it("lowercases You after the first word", () => {
    expect(midSentenceName({ id: meId, name: "Dev User" }, meId)).toBe("you")
    expect(midSentenceName({ id: "other", name: "Alex Chen" }, meId)).toBe(
      "Alex Chen"
    )
    expect(midSentenceName(null, meId)).toBe("someone")
  })
})

const person = (id: string, name: string): Person => ({
  avatar_url: "",
  email: null,
  id,
  is_deleted: false,
  is_placeholder: false,
  name,
})

const me = person("p-me", "Billy Lee")
const alex = person("p-alex", "Alex Chen")

const expense = (overrides: Partial<Expense> = {}): Expense => ({
  category: "dining",
  comment_count: 0,
  conversion_id: null,
  created_at: "2026-11-20T10:00:00Z",
  created_by: me,
  currency: "USD",
  date: "2026-11-20",
  deleted_at: null,
  description: "Dinner at Lupa",
  extras_minor: 0,
  group_id: "g-1",
  group_name: "Lisbon trip",
  id: "e-1",
  items: [],
  kind: "expense",
  my_effect_minor: 4210,
  notes: "Great pasta",
  payers: [{ paid_minor: 8420, person: me }],
  rates_date: null,
  receipt_url: null,
  recurring_schedule_id: null,
  repeat: "monthly",
  shares: [{ owed_minor: 4210, person: me, value: "" }],
  split_method: "equal",
  total_minor: 8420,
  updated_at: "2026-11-20T10:00:00Z",
  updated_by: me,
  ...overrides,
})

describe("expensePeople", () => {
  it("keeps a deleted person who is only on the expense", () => {
    const deleted: Person = {
      ...alex,
      email: null,
      is_deleted: true,
      name: "Deleted user",
    }
    const people = expensePeople(
      expense({
        payers: [{ paid_minor: 1000, person: deleted }],
        shares: [
          { owed_minor: 1000, person: deleted, value: "" },
          { owed_minor: 1000, person: me, value: "" },
        ],
      })
    )
    expect(people.map((entry) => entry.id).sort()).toEqual(
      [deleted.id, me.id].sort()
    )
    expect(people.find((entry) => entry.id === deleted.id)?.isDeleted).toBe(
      true
    )
  })
})

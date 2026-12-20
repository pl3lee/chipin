import { describe, expect, it } from "vitest"

import {
  IOS_TAB_SYMBOLS,
  TAB_LABELS,
  TAB_ROUTES,
  unreadBadgeValue,
} from "./tabs"

describe("tab configuration", () => {
  it("keeps the five destinations and labels the last tab Account", () => {
    expect(TAB_ROUTES).toEqual({
      account: "settings",
      activity: "activity",
      friends: "friends",
      groups: "groups",
      home: "index",
    })
    expect(TAB_LABELS).toEqual({
      index: "Home",
      groups: "Groups",
      friends: "Friends",
      activity: "Activity",
      settings: "Account",
    })
  })

  it("uses SF Symbols for every iPhone tab and a person fallback for Account", () => {
    expect(IOS_TAB_SYMBOLS.home).toEqual({
      default: "house",
      selected: "house.fill",
    })
    expect(IOS_TAB_SYMBOLS.account).toEqual({
      default: "person.crop.circle",
      selected: "person.crop.circle.fill",
    })
    for (const symbol of Object.values(IOS_TAB_SYMBOLS)) {
      expect(symbol.default.length).toBeGreaterThan(0)
      expect(symbol.selected.length).toBeGreaterThan(0)
    }
  })

  it("shows a badge only for unread activity", () => {
    expect(unreadBadgeValue(undefined)).toBeUndefined()
    expect(unreadBadgeValue(0)).toBeUndefined()
    expect(unreadBadgeValue(3)).toBe("3")
  })
})

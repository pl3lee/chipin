import { describe, expect, it } from "vitest"

import {
  AVATAR_COLOR_COUNT,
  avatarColorIndex,
  avatarInitials,
  avatarPalette,
} from "./avatar"

describe("avatarColorIndex", () => {
  it("maps an id to a stable colour in the shared range", () => {
    const index = avatarColorIndex("person-a")
    expect(index).toBeGreaterThanOrEqual(0)
    expect(index).toBeLessThan(AVATAR_COLOR_COUNT)
    expect(avatarColorIndex("person-a")).toBe(index)
    expect(avatarColorIndex("person-b")).toBeGreaterThanOrEqual(0)
  })

  it("uses the unsigned hash the web client uses", () => {
    expect(avatarColorIndex("dev-user")).toBe(
      ((): number => {
        let hash = 0
        for (const char of "dev-user") {
          hash = (hash * 31 + char.charCodeAt(0)) >>> 0
        }
        return hash % AVATAR_COLOR_COUNT
      })()
    )
  })
})

describe("avatarInitials", () => {
  it("takes first and last initials for a full name", () => {
    expect(avatarInitials("Dev User")).toBe("DU")
    expect(avatarInitials("Ada Byron Lovelace")).toBe("AL")
  })

  it("takes two letters for a single name and falls back to a question mark", () => {
    expect(avatarInitials("Dev")).toBe("DE")
    expect(avatarInitials("   ")).toBe("?")
  })
})

describe("avatarPalette", () => {
  it("gives the same background to the same person in one scheme", () => {
    expect(avatarPalette("dev-user", "light")).toEqual(
      avatarPalette("dev-user", "light")
    )
    expect(avatarPalette("dev-user", "dark").background).not.toBe(
      avatarPalette("dev-user", "light").background
    )
  })
})

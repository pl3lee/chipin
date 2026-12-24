import { describe, expect, it } from "vitest"

import {
  AVATAR_COLOR_COUNT,
  avatarColorIndex,
  avatarInitials,
  avatarPalette,
  externalAvatarUrl,
  isLocalAvatarUrl,
  MAX_AVATAR_BYTES,
  validateAvatarFile,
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

const AVATAR_ID = "0195df03-b401-7000-8000-00000000a001"

describe("externalAvatarUrl", () => {
  it("accepts an HTTPS provider photo URL without credentials", () => {
    expect(
      externalAvatarUrl("https://images.example.test/sam.png?size=large")
    ).toBe("https://images.example.test/sam.png?size=large")
    expect(externalAvatarUrl("https://images.example.test")).toBe(
      "https://images.example.test/"
    )
  })

  it("rejects insecure, credentialed and malformed external URLs", () => {
    for (const value of [
      "",
      "http://images.example.test/sam.png",
      "data:image/png;base64,AAAA",
      "javascript:alert(1)",
      "https://user:secret@images.example.test/sam.png",
      "https://user@images.example.test/sam.png",
      "https://:secret@images.example.test/sam.png",
      "not a url",
      "/v1/avatars/0195df03-b401-7000-8000-00000000a001",
    ]) {
      expect(externalAvatarUrl(value)).toBeNull()
    }
  })
})

describe("isLocalAvatarUrl", () => {
  it("accepts only a canonical local avatar UUID path", () => {
    expect(isLocalAvatarUrl(`/v1/avatars/${AVATAR_ID}`)).toBe(true)
    for (const value of [
      "",
      "/v1/avatars/photo.png",
      `/v1/avatars/${AVATAR_ID}/`,
      `/v1/avatars/${AVATAR_ID}?v=1`,
      `/v1/avatars/../${AVATAR_ID}`,
      `/v1/avatars/${AVATAR_ID.toUpperCase()}`,
      "/v1/avatars/00000000-0000-0000-0000-000000000000",
      `//chipin.example.test/v1/avatars/${AVATAR_ID}`,
      `https://chipin.example.test/v1/avatars/${AVATAR_ID}`,
    ]) {
      expect(isLocalAvatarUrl(value)).toBe(false)
    }
  })
})

describe("validateAvatarFile", () => {
  it("caps a profile photo at five mebibytes", () => {
    expect(MAX_AVATAR_BYTES).toBe(5 * 1024 * 1024)
  })

  it("accepts a non-empty JPEG or PNG up to the cap", () => {
    expect(validateAvatarFile("image/jpeg", 1)).toBeNull()
    expect(validateAvatarFile("image/png", MAX_AVATAR_BYTES)).toBeNull()
  })

  it("rejects another media type, an empty file or an oversized image", () => {
    expect(validateAvatarFile("image/gif", 100)).not.toBeNull()
    expect(validateAvatarFile("image/webp", 100)).not.toBeNull()
    expect(validateAvatarFile("image/jpeg", 0)).not.toBeNull()
    expect(validateAvatarFile("image/png", MAX_AVATAR_BYTES + 1)).not.toBeNull()
  })
})

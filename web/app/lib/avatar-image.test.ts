import { describe, expect, it } from "vitest"

import { avatarImageSrc } from "./avatar-image"

const AVATAR_ID = "0a7b6c5d-4e3f-4a2b-9c8d-7e6f5a4b3c2d"

describe("avatarImageSrc", () => {
  it("returns null without a profile photo", () => {
    expect(avatarImageSrc(undefined)).toBeNull()
    expect(avatarImageSrc(null)).toBeNull()
    expect(avatarImageSrc("")).toBeNull()
  })

  it("loads a local photo through the authenticated same-origin proxy", () => {
    expect(avatarImageSrc(`/v1/avatars/${AVATAR_ID}`)).toBe(
      `/v1/avatars/${AVATAR_ID}`
    )
  })

  it("rejects a path that is not a strict local avatar UUID", () => {
    for (const value of [
      "/v1/avatars/photo.png",
      `/v1/avatars/${AVATAR_ID}/`,
      `/v1/avatars/${AVATAR_ID}?size=large`,
      `/v1/avatars/../${AVATAR_ID}`,
      `/v1/avatars/${AVATAR_ID.toUpperCase()}`,
      "/v1/avatars/00000000-0000-0000-0000-000000000000",
      `//chipin.example.test/v1/avatars/${AVATAR_ID}`,
    ]) {
      expect(avatarImageSrc(value)).toBeNull()
    }
  })

  it("resolves an external photo over HTTPS without credentials", () => {
    expect(avatarImageSrc("https://images.example.test/sam.png")).toBe(
      "https://images.example.test/sam.png"
    )
    for (const value of [
      "http://images.example.test/sam.png",
      "data:image/png;base64,AAAA",
      "https://user:secret@images.example.test/sam.png",
      "not a url",
    ]) {
      expect(avatarImageSrc(value)).toBeNull()
    }
  })
})

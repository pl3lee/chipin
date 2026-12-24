import { describe, expect, it, vi } from "vitest"

vi.mock("@/session/use-session", () => ({
  useSession: () => ({ origin: null, token: null }),
}))

import { avatarSource } from "./avatar-source"

const ORIGIN = "https://chipin.example.test"
const TOKEN = "session-token"
const AVATAR_ID = "0a7b6c5d-4e3f-4a2b-9c8d-7e6f5a4b3c2d"

describe("avatarSource", () => {
  it("returns undefined when the member has no photo", () => {
    expect(avatarSource(undefined, ORIGIN, TOKEN)).toBeUndefined()
    expect(avatarSource("", ORIGIN, TOKEN)).toBeUndefined()
  })

  it("authenticates only the local avatar UUID path", () => {
    expect(avatarSource(`/v1/avatars/${AVATAR_ID}`, ORIGIN, TOKEN)).toEqual({
      headers: { Authorization: `Bearer ${TOKEN}` },
      uri: `${ORIGIN}/v1/avatars/${AVATAR_ID}`,
    })
  })

  it("needs a server and a session before requesting a local photo", () => {
    expect(
      avatarSource(`/v1/avatars/${AVATAR_ID}`, null, TOKEN)
    ).toBeUndefined()
    expect(
      avatarSource(`/v1/avatars/${AVATAR_ID}`, ORIGIN, null)
    ).toBeUndefined()
  })

  it("never authenticates a path that is not a strict local UUID", () => {
    for (const url of [
      "/v1/avatars/photo.png",
      `/v1/avatars/${AVATAR_ID}/`,
      `/v1/avatars/${AVATAR_ID}?size=large`,
      `/v1/avatars/../${AVATAR_ID}`,
      `/v1/avatars/${AVATAR_ID.toUpperCase()}`,
      "/v1/avatars/00000000-0000-0000-0000-000000000000",
      `//chipin.example.test/v1/avatars/${AVATAR_ID}`,
      `https://chipin.example.test/v1/avatars/${AVATAR_ID}`,
      "https://images.example.test/sam.png",
    ]) {
      const source = avatarSource(url, ORIGIN, TOKEN)
      expect(source?.headers).toBeUndefined()
    }
  })

  it("resolves external photos over HTTPS without ChipIn credentials", () => {
    expect(
      avatarSource("https://images.example.test/sam.png", ORIGIN, TOKEN)
    ).toEqual({ uri: "https://images.example.test/sam.png" })
  })

  it("rejects insecure or malformed external photo URLs", () => {
    for (const url of [
      "http://images.example.test/sam.png",
      "data:image/png;base64,AAAA",
      "https://user:secret@images.example.test/sam.png",
      "not a url",
    ]) {
      expect(avatarSource(url, ORIGIN, TOKEN)).toBeUndefined()
    }
  })
})

import { describe, expect, it } from "vitest"

import { inviteToken, inviteTokenFromUrl } from "./group-invite"

describe("inviteToken", () => {
  it("reads a bare token", () => {
    expect(inviteToken("3vJ0aQ_-9x")).toBe("3vJ0aQ_-9x")
    expect(inviteToken("  abc123  ")).toBe("abc123")
  })

  it("reads the token out of a pasted invite link", () => {
    expect(inviteToken("https://chipin.example.com/join/abc123")).toBe("abc123")
    expect(inviteToken("http://10.0.2.2:5173/join/abc123/")).toBe("abc123")
    expect(inviteToken("https://chipin.example.com/join/abc123?x=1")).toBe(
      "abc123"
    )
    expect(inviteToken("chipin.example.com/join/abc123")).toBe("abc123")
    expect(inviteToken("chipin://join/abc123")).toBe("abc123")
  })

  it("rejects anything that is not an invite", () => {
    expect(inviteToken("")).toBeNull()
    expect(inviteToken("   ")).toBeNull()
    expect(inviteToken("https://chipin.example.com/app/groups")).toBeNull()
    expect(inviteToken("https://chipin.example.com/join/")).toBeNull()
    expect(inviteToken("hello world")).toBeNull()
  })
})

describe("inviteTokenFromUrl", () => {
  it("reads the token out of an invite link", () => {
    expect(inviteTokenFromUrl("https://chipin.example.com/join/abc123")).toBe(
      "abc123"
    )
    expect(inviteTokenFromUrl("chipin://join/abc123")).toBe("abc123")
  })

  it("treats a server address as an address, not an invite", () => {
    expect(inviteTokenFromUrl("localhost")).toBeNull()
    expect(inviteTokenFromUrl("chipin.example.com")).toBeNull()
    expect(inviteTokenFromUrl("http://10.0.2.2:5173")).toBeNull()
  })
})

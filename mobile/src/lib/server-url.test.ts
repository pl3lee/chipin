import { describe, expect, it } from "vitest"

import { normalizeServerUrl, ServerUrlError, serverHost } from "./server-url"

describe("normalizeServerUrl", () => {
  it("adds https to a bare host", () => {
    expect(normalizeServerUrl("chipin.example.com").origin).toBe(
      "https://chipin.example.com"
    )
  })

  it("trims whitespace", () => {
    expect(normalizeServerUrl("  chipin.example.com  ").origin).toBe(
      "https://chipin.example.com"
    )
  })

  it("keeps an explicit port", () => {
    expect(normalizeServerUrl("https://chipin.example.com:8443").origin).toBe(
      "https://chipin.example.com:8443"
    )
  })

  it("adds https to a bare host with a port", () => {
    expect(normalizeServerUrl("192.168.1.20:5173").origin).toBe(
      "https://192.168.1.20:5173"
    )
  })

  it("allows http and marks it insecure", () => {
    expect(normalizeServerUrl("http://192.168.1.20:5173/")).toEqual({
      insecure: true,
      origin: "http://192.168.1.20:5173",
    })
  })

  it("marks https as secure", () => {
    expect(normalizeServerUrl("https://chipin.example.com").insecure).toBe(
      false
    )
  })

  it("drops path, query, hash and trailing slash", () => {
    expect(
      normalizeServerUrl("https://chipin.example.com/app/groups?tab=all#top")
        .origin
    ).toBe("https://chipin.example.com")
  })

  it("drops the path of an http origin", () => {
    expect(normalizeServerUrl("http://10.0.2.2:5173/auth").origin).toBe(
      "http://10.0.2.2:5173"
    )
  })

  it("rejects an empty address", () => {
    expect(() => normalizeServerUrl("   ")).toThrowError(ServerUrlError)
  })

  it("rejects a non-http scheme", () => {
    expect(() => normalizeServerUrl("ftp://chipin.example.com")).toThrowError(
      /https:\/\/ or http:\/\//
    )
  })

  it("rejects a malformed address", () => {
    expect(() => normalizeServerUrl("https://")).toThrowError(ServerUrlError)
  })

  it("accepts a trailing root dot", () => {
    expect(normalizeServerUrl("https://chipin.example.com./").origin).toBe(
      "https://chipin.example.com."
    )
  })

  it("accepts a bracketed IPv6 host with a port", () => {
    expect(normalizeServerUrl("http://[2001:db8::1]:15173").origin).toBe(
      "http://[2001:db8::1]:15173"
    )
  })

  it("rejects a malformed host", () => {
    expect(() =>
      normalizeServerUrl("https://(chipin.example.com")
    ).toThrowError(ServerUrlError)
  })

  it("rejects underscores in the host", () => {
    expect(() =>
      normalizeServerUrl("https://foo_bar.example.com")
    ).toThrowError(ServerUrlError)
  })

  it("rejects credentials in the address", () => {
    expect(() =>
      normalizeServerUrl("https://me:secret@chipin.example.com")
    ).toThrowError(ServerUrlError)
  })
})

describe("serverHost", () => {
  it("returns the host and port", () => {
    expect(serverHost("http://10.0.2.2:5173")).toBe("10.0.2.2:5173")
  })

  it("falls back to the input when it cannot parse", () => {
    expect(serverHost("not a url")).toBe("not a url")
  })
})

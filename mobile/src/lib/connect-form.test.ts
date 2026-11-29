import { describe, expect, it } from "vitest"

import { describeServerAddress } from "./connect-form"
import { USE_HTTPS_MESSAGE } from "./server-url"

describe("describeServerAddress", () => {
  it("refuses a plain-http address on the internet in a release build", () => {
    expect(
      describeServerAddress("http://chipin.example.com", { release: true })
    ).toEqual({ httpsError: USE_HTTPS_MESSAGE, insecure: false })
  })

  it("allows plain http to a server on this device in a release build", () => {
    for (const address of [
      "http://localhost:5173",
      "http://127.0.0.1:15173",
      "http://10.0.2.2:15173",
      "http://chipin.local:8080",
    ]) {
      expect(describeServerAddress(address, { release: true })).toEqual({
        httpsError: null,
        insecure: true,
      })
    }
  })

  it("warns instead of refusing plain http in a development build", () => {
    expect(
      describeServerAddress("http://192.168.1.20:5173", { release: false })
    ).toEqual({ httpsError: null, insecure: true })
  })

  it("says nothing about an https address", () => {
    expect(
      describeServerAddress("https://chipin.example.com", { release: true })
    ).toEqual({ httpsError: null, insecure: false })
  })

  it("adds https to a bare host", () => {
    expect(
      describeServerAddress("chipin.example.com", { release: true })
    ).toEqual({ httpsError: null, insecure: false })
  })

  it("leaves a half-typed address to the button state", () => {
    expect(describeServerAddress("", { release: true })).toEqual({
      httpsError: null,
      insecure: false,
    })
    expect(describeServerAddress("htt", { release: true })).toEqual({
      httpsError: null,
      insecure: false,
    })
  })
})

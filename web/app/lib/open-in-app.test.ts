import { describe, expect, it } from "vitest"

import { detectAppPlatform, inviteAppLink, isInviteToken } from "./open-in-app"

const iphoneSafari =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
const ipadSafari =
  "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
const ipadDesktopMode =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15"
const androidChrome =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Mobile Safari/537.36"
const windowsChrome =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"

describe("detectAppPlatform", () => {
  it.each([
    ["iPhone Safari", iphoneSafari, 5, "ios"],
    ["iPad Safari", ipadSafari, 5, "ios"],
    ["iPadOS desktop-mode Safari", ipadDesktopMode, 5, "ios"],
    ["Mac desktop Safari without touch", ipadDesktopMode, 0, null],
    ["Android Chrome", androidChrome, 5, "android"],
    ["Windows desktop Chrome", windowsChrome, 0, null],
  ])("%s", (_name, userAgent, maxTouchPoints, expected) => {
    expect(detectAppPlatform(userAgent, maxTouchPoints)).toBe(expected)
  })
})

describe("inviteAppLink", () => {
  it("puts the token in the path and the encoded origin in server", () => {
    expect(inviteAppLink("3vJ0aQ_-9x", "https://chipin.example.com")).toBe(
      "chipin://join/3vJ0aQ_-9x?server=https%3A%2F%2Fchipin.example.com"
    )
    expect(inviteAppLink("tok", "http://192.168.1.10:5173")).toBe(
      "chipin://join/tok?server=http%3A%2F%2F192.168.1.10%3A5173"
    )
  })
})

describe("isInviteToken", () => {
  it.each([
    ["3vJ0aQ_-9x", true],
    ["abc123", true],
    ["", false],
    ["has space", false],
    ["slash/token", false],
    [null, false],
    [undefined, false],
  ])("%s is %s", (value, expected) => {
    expect(isInviteToken(value)).toBe(expected)
  })
})

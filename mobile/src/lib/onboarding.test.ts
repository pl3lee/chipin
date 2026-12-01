import { describe, expect, it } from "vitest"

import {
  aboutNext,
  aboutPrefill,
  aboutSkip,
  afterComplete,
  choiceDestination,
  introNext,
  introSkip,
  inviteTokenFromPath,
  needsOnboarding,
  ONBOARDING_COMPLETE_NOTICE,
  ONBOARDING_INTRO_PAGES,
} from "./onboarding"

const person = (overrides: Record<string, unknown> = {}) => ({
  default_currency: "USD",
  name: "Ada Lovelace",
  needs_onboarding: true,
  ...overrides,
})

describe("ONBOARDING_INTRO_PAGES", () => {
  it("is a pager of three pages at most", () => {
    expect(ONBOARDING_INTRO_PAGES.length).toBeLessThanOrEqual(3)
    expect(ONBOARDING_INTRO_PAGES.length).toBeGreaterThan(0)
  })

  it("gives every page a title, a body and an icon", () => {
    for (const page of ONBOARDING_INTRO_PAGES) {
      expect(page.title).not.toBe("")
      expect(page.body).not.toBe("")
      expect(page.icon).not.toBe("")
    }
  })
})

describe("needsOnboarding", () => {
  it("shows the flow for a person who has not finished it", () => {
    expect(needsOnboarding(person())).toBe(true)
  })

  it("stays out of the way when the server says the person is done", () => {
    expect(needsOnboarding(person({ needs_onboarding: false }))).toBe(false)
  })

  it("treats a server without the field as a finished person", () => {
    expect(needsOnboarding(person({ needs_onboarding: undefined }))).toBe(false)
  })

  it("does nothing without a person", () => {
    expect(needsOnboarding(undefined)).toBe(false)
    expect(needsOnboarding(null)).toBe(false)
  })
})

describe("aboutPrefill", () => {
  it("starts on the phone's currency, not the server's", () => {
    expect(aboutPrefill(person({ default_currency: "USD" }), "CAD")).toEqual({
      currency: "CAD",
      name: "Ada Lovelace",
    })
  })

  it("falls back to the server's currency without a locale", () => {
    expect(aboutPrefill(person({ default_currency: "EUR" }), null)).toEqual({
      currency: "EUR",
      name: "Ada Lovelace",
    })
  })
})

describe("introNext and introSkip", () => {
  it("walks a new person to the second step", () => {
    expect(introNext(false)).toEqual({
      kind: "push",
      path: "/onboarding/about",
    })
  })

  it("leaves a new person's Skip on the app", () => {
    expect(introSkip(false)).toEqual({ kind: "navigate", path: "/(tabs)" })
  })

  it("goes back where they came from when Settings shows the introduction", () => {
    expect(introNext(true)).toEqual({ kind: "back" })
    expect(introSkip(true)).toEqual({ kind: "back" })
  })
})

describe("aboutNext", () => {
  it("walks on to the last step", () => {
    expect(aboutNext(null)).toEqual({
      kind: "push",
      path: "/onboarding/start",
    })
  })

  it("hands an invited person to the join screen", () => {
    expect(aboutNext("tok_123")).toEqual({
      kind: "replace",
      path: "/join/tok_123",
    })
  })

  it("takes the same way out when the step is skipped", () => {
    expect(aboutSkip(null)).toEqual(aboutNext(null))
    expect(aboutSkip("tok_123")).toEqual(aboutNext("tok_123"))
  })
})

describe("choiceDestination", () => {
  it("opens the group editor, the friends screen or the app", () => {
    expect(choiceDestination("group")).toEqual({
      kind: "replace",
      path: "/group/new",
    })
    expect(choiceDestination("friend")).toEqual({
      kind: "navigate",
      path: "/(tabs)/friends",
    })
    expect(choiceDestination("look")).toEqual({
      kind: "navigate",
      path: "/(tabs)",
    })
  })
})

describe("inviteTokenFromPath", () => {
  it("reads the token of a join screen", () => {
    expect(inviteTokenFromPath("/join/tok_123")).toBe("tok_123")
    expect(inviteTokenFromPath("/join/tok_123?claim=x")).toBe("tok_123")
  })

  it("answers nothing for another screen", () => {
    expect(inviteTokenFromPath("/join")).toBeNull()
    expect(inviteTokenFromPath("/(tabs)")).toBeNull()
    expect(inviteTokenFromPath("/join/")).toBeNull()
  })
})

describe("afterComplete", () => {
  const target = { kind: "navigate", path: "/(tabs)" } as const

  it("leaves once the server has the completion", () => {
    expect(afterComplete("choice", true, target)).toEqual({
      kind: "leave",
      notice: null,
      target,
    })
  })

  it("keeps a choice on the step so the next tap retries", () => {
    expect(afterComplete("choice", false, target)).toEqual({
      kind: "stay",
      notice: ONBOARDING_COMPLETE_NOTICE,
    })
  })

  it("still lets a Skip leave, because the flow returns next launch", () => {
    expect(afterComplete("skip", false, target)).toEqual({
      kind: "leave",
      notice: null,
      target,
    })
  })
})

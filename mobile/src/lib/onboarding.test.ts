import { describe, expect, it, vi } from "vitest"

import {
  aboutNext,
  aboutPrefill,
  aboutSkip,
  choiceDestination,
  introNext,
  introSkip,
  inviteReached,
  inviteTokenFromPath,
  needsOnboarding,
  ONBOARDING_INTRO_PAGES,
  onboardingDoneFor,
  sendCompletion,
  shouldShowFlow,
} from "./onboarding"

const person = (overrides: Record<string, unknown> = {}) => ({
  default_currency: "USD",
  id: "person-a",
  name: "Ada Lovelace",
  needs_onboarding: true,
  ...overrides,
})

const done = (overrides: Record<string, unknown> = {}) => ({
  origin: "https://chipin.example",
  personId: "person-a",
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

  it("splits, settles up, then explains currencies", () => {
    expect(ONBOARDING_INTRO_PAGES.map((page) => page.title)).toEqual([
      "Split anything",
      "Settle up",
      "Every currency",
    ])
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

describe("onboardingDoneFor", () => {
  it("matches the person who finished on this server", () => {
    expect(onboardingDoneFor(done(), person(), "https://chipin.example")).toBe(
      true
    )
  })

  it("does not match another person on the same phone", () => {
    expect(
      onboardingDoneFor(
        done(),
        person({ id: "person-b" }),
        "https://chipin.example"
      )
    ).toBe(false)
  })

  it("does not match the same person on another server", () => {
    expect(onboardingDoneFor(done(), person(), "https://other.example")).toBe(
      false
    )
  })

  it("does not match without a record, a person or a server", () => {
    expect(onboardingDoneFor(null, person(), "https://chipin.example")).toBe(
      false
    )
    expect(onboardingDoneFor(done(), null, "https://chipin.example")).toBe(
      false
    )
    expect(onboardingDoneFor(done(), person(), null)).toBe(false)
  })
})

describe("shouldShowFlow", () => {
  it("shows the flow for an unfinished person with no record", () => {
    expect(shouldShowFlow(person(), null, "https://chipin.example")).toBe(true)
  })

  it("keeps an unfinished person out of it once this phone finished", () => {
    expect(shouldShowFlow(person(), done(), "https://chipin.example")).toBe(
      false
    )
  })

  it("shows the flow to another person who signs in on the same phone", () => {
    expect(
      shouldShowFlow(
        person({ id: "person-b" }),
        done(),
        "https://chipin.example"
      )
    ).toBe(true)
  })

  it("never shows the flow to a person the server calls finished", () => {
    expect(
      shouldShowFlow(
        person({ needs_onboarding: false }),
        null,
        "https://chipin.example"
      )
    ).toBe(false)
  })
})

describe("sendCompletion", () => {
  it("sends once and records the completion the server took", async () => {
    const send = vi.fn().mockResolvedValue(undefined)
    const onDone = vi.fn()

    await expect(sendCompletion(send, onDone)).resolves.toBe(true)
    expect(send).toHaveBeenCalledTimes(1)
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it("keeps the completion for the next start when the phone is offline", async () => {
    const send = vi.fn().mockRejectedValue(new Error("Network request failed"))
    const onDone = vi.fn()

    await expect(sendCompletion(send, onDone)).resolves.toBe(false)
    expect(onDone).not.toHaveBeenCalled()
  })

  it("answers a refused call instead of throwing", async () => {
    const send = vi.fn().mockRejectedValue("offline")
    const onDone = vi.fn()

    await expect(sendCompletion(send, onDone)).resolves.toBe(false)
    expect(onDone).not.toHaveBeenCalled()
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
})

describe("aboutSkip", () => {
  it("finishes the flow without saving for a person with no invite", () => {
    expect(aboutSkip(null)).toEqual({ kind: "navigate", path: "/(tabs)" })
  })

  it("hands an invited person to the join screen too", () => {
    expect(aboutSkip("tok_123")).toEqual({
      kind: "replace",
      path: "/join/tok_123",
    })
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

describe("inviteReached", () => {
  it("ends the invite on the join screen it names", () => {
    expect(inviteReached("tok_123", "tok_123")).toBe(true)
  })

  it("keeps the invite for another join screen or no invite", () => {
    expect(inviteReached("tok_123", "tok_456")).toBe(false)
    expect(inviteReached(null, "tok_123")).toBe(false)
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

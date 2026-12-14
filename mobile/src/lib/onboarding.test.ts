import { describe, expect, it, vi } from "vitest"

import type { OnboardingDone, OnboardingMe } from "./onboarding"
import {
  aboutNext,
  aboutPrefill,
  aboutSkip,
  changeServerConfirmation,
  choiceDestination,
  completionLanded,
  completionPending,
  completionSent,
  firstRunAction,
  inFirstRun,
  introNext,
  introSkip,
  inviteReached,
  inviteTokenFromPath,
  needsOnboarding,
  noteCompletionSent,
  ONBOARDING_INTRO_PAGES,
  onboardingDoneFor,
  resetOpenedPushPaths,
  sendCompletion,
  setupRecordKey,
  shouldAskPushPermission,
  shouldShowFinishSetupCard,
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

describe("inFirstRun", () => {
  const cases: readonly {
    expected: boolean
    label: string
    me: OnboardingMe | null
    recorded: OnboardingDone | null
  }[] = [
    {
      expected: true,
      label: "the person is not loaded",
      me: null,
      recorded: null,
    },
    {
      expected: true,
      label: "the server still asks",
      me: person(),
      recorded: null,
    },
    {
      expected: true,
      label: "the completion is not confirmed",
      me: person({ needs_onboarding: false }),
      recorded: done(),
    },
    {
      expected: false,
      label: "the flow is finished",
      me: person({ needs_onboarding: false }),
      recorded: null,
    },
  ]

  it.each(cases)("answers $label with $expected", ({
    expected,
    me,
    recorded,
  }) => {
    expect(inFirstRun(me, recorded)).toBe(expected)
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

const gate = (overrides: Record<string, unknown> = {}) =>
  firstRunAction({
    decided: false,
    done: null,
    invite: null,
    joinToken: null,
    me: person(),
    origin: "https://chipin.example",
    pathname: "/(tabs)",
    pushPath: null,
    signedIn: true,
    ...overrides,
  })

describe("firstRunAction", () => {
  it("opens step b from a join link the app was started on", () => {
    // The link that started the app stores no pending invite while signed in,
    // so the join token of the screen alone has to carry it.
    expect(gate({ joinToken: "tok_123", pathname: "/join/tok_123" })).toEqual({
      kind: "about",
      invite: "tok_123",
    })
  })

  it("opens step b for a person who restarted on the step and kept the invite", () => {
    expect(gate({ invite: "tok_123", pathname: "/(tabs)" })).toEqual({
      kind: "about",
      invite: "tok_123",
    })
  })

  it("starts the introduction for a person with no invite", () => {
    expect(gate()).toEqual({ kind: "intro" })
  })

  it("does nothing once the gate has decided", () => {
    expect(gate({ decided: true })).toEqual({ kind: "none" })
    expect(gate({ decided: true, invite: "tok_123" })).toEqual({
      kind: "none",
    })
  })

  it("keeps the join screen for a person who has finished the flow", () => {
    expect(
      gate({
        joinToken: "tok_123",
        me: person({ needs_onboarding: false }),
        pathname: "/join/tok_123",
      })
    ).toEqual({ kind: "none" })
  })

  it("opens a pending invite for a person who has finished the flow", () => {
    expect(
      gate({
        invite: "tok_123",
        me: person({ needs_onboarding: false }),
        pathname: "/app",
      })
    ).toEqual({ kind: "join", invite: "tok_123" })
  })

  it("does not start the flow for a person this phone recorded", () => {
    expect(gate({ done: done(), pathname: "/app" })).toEqual({ kind: "none" })
  })

  it("waits for the person the server sends", () => {
    expect(gate({ me: null })).toEqual({ kind: "wait" })
    expect(gate({ joinToken: "tok_123", me: null })).toEqual({ kind: "wait" })
  })

  it("does nothing for a signed-out phone, even with a person left over", () => {
    expect(gate({ signedIn: false })).toEqual({ kind: "none" })
    expect(gate({ invite: "tok_123", signedIn: false })).toEqual({
      kind: "none",
    })
  })

  it("leaves the confirmation for another server alone", () => {
    expect(gate({ pathname: "/invite-server" })).toEqual({ kind: "none" })
    expect(gate({ invite: "tok_old", pathname: "/invite-server" })).toEqual({
      kind: "none",
    })
  })

  it("opens a pending push path once nothing else is owed", () => {
    const finished = person({ needs_onboarding: false })
    expect(
      gate({
        me: finished,
        pathname: "/(tabs)",
        pushPath: {
          path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
          storedAt: 1111,
        },
      })
    ).toEqual({
      kind: "push",
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
    })
    expect(
      gate({
        decided: true,
        me: finished,
        pushPath: {
          path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
          storedAt: 4444,
        },
      })
    ).toEqual({
      kind: "push",
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
    })
  })

  it("opens a given stored push path at most once", () => {
    const finished = person({ needs_onboarding: false })
    const stored = {
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      storedAt: 2222,
    }
    expect(
      gate({ me: finished, pathname: "/(tabs)", pushPath: stored })
    ).toEqual({
      kind: "push",
      path: stored.path,
    })
    expect(
      gate({ me: finished, pathname: "/(tabs)", pushPath: stored })
    ).toEqual({
      kind: "none",
    })
    expect(
      gate({
        me: finished,
        pathname: "/(tabs)",
        pushPath: { path: stored.path, storedAt: 3333 },
      })
    ).toEqual({ kind: "push", path: stored.path })
  })

  it("opens a stored push path again after the opened set is reset at session end", () => {
    const finished = person({ needs_onboarding: false })
    const stored = {
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      storedAt: 7777,
    }
    expect(
      gate({ me: finished, pathname: "/(tabs)", pushPath: stored })
    ).toEqual({
      kind: "push",
      path: stored.path,
    })
    expect(
      gate({ me: finished, pathname: "/(tabs)", pushPath: stored })
    ).toEqual({
      kind: "none",
    })
    resetOpenedPushPaths()
    expect(
      gate({ me: finished, pathname: "/(tabs)", pushPath: stored })
    ).toEqual({
      kind: "push",
      path: stored.path,
    })
  })

  it("puts a pending invite and the first run ahead of a push path", () => {
    const finished = person({ needs_onboarding: false })
    expect(
      gate({
        invite: "tok_123",
        me: finished,
        pushPath: {
          path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
          storedAt: 1111,
        },
      })
    ).toEqual({ kind: "join", invite: "tok_123" })
    expect(
      gate({
        pushPath: {
          path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
          storedAt: 1111,
        },
      })
    ).toEqual({
      kind: "intro",
    })
  })

  it("leaves a push destination the phone is already on alone", () => {
    const finished = person({ needs_onboarding: false })
    expect(
      gate({
        me: finished,
        pathname: "/activity",
        pushPath: { path: "/(tabs)/activity", storedAt: 5555 },
      })
    ).toEqual({ kind: "none" })
    expect(
      gate({
        me: finished,
        pushPath: {
          path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
          storedAt: 1111,
        },
        signedIn: false,
      })
    ).toEqual({
      kind: "none",
    })
    expect(
      gate({
        me: null,
        pushPath: {
          path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
          storedAt: 1111,
        },
      })
    ).toEqual({
      kind: "wait",
    })
  })

  it("leaves the flow and the sign-in screens alone", () => {
    expect(gate({ pathname: "/onboarding" })).toEqual({ kind: "none" })
    expect(gate({ pathname: "/onboarding/about" })).toEqual({ kind: "none" })
    expect(gate({ pathname: "/sign-in" })).toEqual({ kind: "none" })
    expect(gate({ pathname: "/review-sign-in" })).toEqual({ kind: "none" })
    expect(gate({ pathname: "/connect" })).toEqual({ kind: "none" })
  })
})

describe("completionPending", () => {
  const pending = (overrides: Record<string, unknown> = {}) =>
    completionPending({
      done: done(),
      me: person(),
      origin: "https://chipin.example",
      sent: false,
      ...overrides,
    })

  it("sends a completion the phone recorded but the server still misses", () => {
    expect(pending()).toBe(true)
  })

  it("sends nothing twice in one launch", () => {
    expect(pending({ sent: true })).toBe(false)
  })

  it("sends nothing for a person the server calls finished", () => {
    expect(pending({ me: person({ needs_onboarding: false }) })).toBe(false)
  })

  it("sends nothing without a record, a person or a server", () => {
    expect(pending({ done: null })).toBe(false)
    expect(pending({ me: null })).toBe(false)
    expect(pending({ origin: null })).toBe(false)
  })

  it("sends nothing recorded for another person or another server", () => {
    expect(pending({ me: person({ id: "person-b" }) })).toBe(false)
    expect(pending({ origin: "https://other.example" })).toBe(false)
  })
})

describe("noteCompletionSent", () => {
  it("remembers one call per person and server", () => {
    const record = { origin: "https://chipin.example", personId: "person-sent" }
    expect(completionSent(record)).toBe(false)
    noteCompletionSent(record)
    expect(completionSent(record)).toBe(true)
    expect(completionSent({ ...record, personId: "person-other" })).toBe(false)
  })
})

describe("completionLanded", () => {
  const sent = { origin: "https://chipin.example", personId: "person-a" }

  it("lets the answer through for the person who sent it", () => {
    expect(
      completionLanded({
        done: done(),
        origin: "https://chipin.example",
        sent,
      })
    ).toBe(true)
  })

  it("drops the answer after a sign-out", () => {
    expect(completionLanded({ done: null, origin: null, sent })).toBe(false)
  })

  it("drops the answer after another person signed in", () => {
    expect(
      completionLanded({
        done: done({ personId: "person-b" }),
        origin: "https://chipin.example",
        sent,
      })
    ).toBe(false)
  })

  it("drops the answer after the server changed", () => {
    expect(
      completionLanded({
        done: done(),
        origin: "https://other.example",
        sent,
      })
    ).toBe(false)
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

  it("dismisses setup when a new person skips the introduction", () => {
    expect(introSkip(false)).toEqual({ kind: "dismissTo", path: "/(tabs)" })
  })

  it("goes back where they came from when Settings shows the introduction", () => {
    expect(introNext(true)).toEqual({ kind: "back" })
    expect(introSkip(true)).toEqual({ kind: "back" })
  })
})

describe("aboutNext", () => {
  it("walks on to the start step for a person with no invite", () => {
    expect(aboutNext({ invite: null, standalone: false })).toEqual({
      kind: "push",
      path: "/onboarding/start",
    })
  })

  it("hands an invited person to the join screen", () => {
    expect(aboutNext({ invite: "tok_123", standalone: false })).toEqual({
      kind: "replace",
      path: "/join/tok_123",
    })
  })

  it("carries a pasted draft to the join screen", () => {
    expect(
      aboutNext({
        invite: "tok_123",
        pasted: "https://other.example.com/join/tok_123",
        standalone: false,
      })
    ).toEqual({
      kind: "replace",
      path: "/join/tok_123?pasted=https%3A%2F%2Fother.example.com%2Fjoin%2Ftok_123",
    })
  })

  it("returns a standalone About you to Home", () => {
    expect(aboutNext({ invite: null, standalone: true })).toEqual({
      kind: "dismissTo",
      path: "/(tabs)",
    })
  })
})

describe("aboutSkip", () => {
  it("finishes the flow without saving for a person with no invite", () => {
    expect(aboutSkip({ invite: null, standalone: false })).toEqual({
      kind: "dismissTo",
      path: "/(tabs)",
    })
  })

  it("hands an invited person to the join screen too", () => {
    expect(aboutSkip({ invite: "tok_123", standalone: false })).toEqual({
      kind: "replace",
      path: "/join/tok_123",
    })
  })

  it("goes back from a standalone About you and keeps the card for Home", () => {
    expect(aboutSkip({ invite: null, standalone: true })).toEqual({
      kind: "back",
    })
  })
})

describe("shouldAskPushPermission", () => {
  it("asks only when the switch is on and the phone was never asked", () => {
    expect(
      shouldAskPushPermission({ notify: true, permission: "undetermined" })
    ).toBe(true)
    expect(
      shouldAskPushPermission({ notify: false, permission: "undetermined" })
    ).toBe(false)
    expect(
      shouldAskPushPermission({ notify: true, permission: "granted" })
    ).toBe(false)
    expect(shouldAskPushPermission({ notify: true, permission: null })).toBe(
      false
    )
  })
})

describe("shouldShowFinishSetupCard", () => {
  const records = {
    [setupRecordKey("https://chipin.example", "person-a")]: {
      aboutSaved: false,
      origin: "https://chipin.example",
      personId: "person-a",
      skipped: true,
    },
  }

  it("shows for the person who skipped on this server", () => {
    expect(
      shouldShowFinishSetupCard({
        me: person(),
        origin: "https://chipin.example",
        records,
      })
    ).toBe(true)
  })

  it("never shows without a record, for another person or another server", () => {
    expect(
      shouldShowFinishSetupCard({
        me: person(),
        origin: "https://chipin.example",
        records: {},
      })
    ).toBe(false)
    expect(
      shouldShowFinishSetupCard({
        me: person({ id: "person-b" }),
        origin: "https://chipin.example",
        records,
      })
    ).toBe(false)
    expect(
      shouldShowFinishSetupCard({
        me: person(),
        origin: "https://other.example",
        records,
      })
    ).toBe(false)
    expect(
      shouldShowFinishSetupCard({
        me: null,
        origin: "https://chipin.example",
        records,
      })
    ).toBe(false)
  })

  it("never shows once About you was saved, even after a later Skip", () => {
    expect(
      shouldShowFinishSetupCard({
        me: person(),
        origin: "https://chipin.example",
        records: {
          [setupRecordKey("https://chipin.example", "person-a")]: {
            aboutSaved: true,
            origin: "https://chipin.example",
            personId: "person-a",
            skipped: true,
          },
        },
      })
    ).toBe(false)
  })
})

describe("changeServerConfirmation", () => {
  it("asks before dropping a pending invite", () => {
    expect(changeServerConfirmation("tok_123")).toEqual({
      body: "The group invite you opened will be dropped.",
      title: "Change server?",
    })
  })

  it("does not ask without a pending invite", () => {
    expect(changeServerConfirmation(null)).toBeNull()
  })
})

describe("choiceDestination", () => {
  it("leaves setup for the group editor, the Add a friend sheet or Home", () => {
    expect(choiceDestination("group")).toEqual({
      kind: "replace",
      path: "/group/new",
    })
    expect(choiceDestination("friend")).toEqual({
      kind: "dismissTo",
      path: "/(tabs)/friends?addFriend=1",
    })
    expect(choiceDestination("look")).toEqual({
      kind: "dismissTo",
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

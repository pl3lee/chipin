import { createMemoryRouter } from "react-router"
import { describe, expect, it, vi } from "vitest"

import { createDraftNavigation } from "./draft-navigation"

describe("draft navigation", () => {
  it.each([
    "PUSH",
    "REPLACE",
    "POP",
  ] as const)("keeps both drafts until all confirmations for a %s", async (action) => {
    const router = createMemoryRouter([{ path: "*" }], {
      initialEntries: ["/app?from=history", "/app/settings"],
    })
    try {
      const navigation = createDraftNavigation()
      const discardProfile = vi.fn()
      const discardPayment = vi.fn()
      navigation.register("profile", {
        check: () => "discard",
        discard: discardProfile,
      })
      navigation.register("payment", {
        check: () => "discard",
        discard: discardPayment,
      })
      router.getBlocker("shell", navigation.shouldBlock)
      const attempt = () =>
        action === "POP"
          ? router.navigate(-1)
          : router.navigate("/app?from=link", {
              replace: action === "REPLACE",
            })

      await attempt()
      const first = router.state.blockers.get("shell")
      if (first?.state !== "blocked") {
        throw new Error("Expected blocked navigation")
      }
      expect(navigation.prompt()).toBe("payment")
      expect(navigation.confirm(first.proceed)).toBe("profile")
      expect(router.state.location.pathname).toBe("/app/settings")
      expect(discardPayment).not.toHaveBeenCalled()
      expect(discardProfile).not.toHaveBeenCalled()

      navigation.cancel()
      first.reset()
      expect(navigation.prompt()).toBeNull()
      expect(router.state.location.pathname).toBe("/app/settings")
      expect(discardPayment).not.toHaveBeenCalled()
      expect(discardProfile).not.toHaveBeenCalled()

      await attempt()
      const second = router.state.blockers.get("shell")
      if (second?.state !== "blocked") {
        throw new Error("Expected blocked navigation after keeping drafts")
      }
      expect(navigation.prompt()).toBe("payment")
      expect(navigation.confirm(second.proceed)).toBe("profile")
      expect(navigation.confirm(second.proceed)).toBeNull()

      await vi.waitFor(() => {
        expect(router.state.location.pathname).toBe("/app")
      })
      expect(router.state.historyAction).toBe(action)
      expect(router.state.location.search).toBe(
        action === "POP" ? "?from=history" : "?from=link"
      )
      expect(discardPayment).toHaveBeenCalledOnce()
      expect(discardProfile).toHaveBeenCalledOnce()
    } finally {
      router.dispose()
    }
  })

  it.each([
    "payment",
    "group",
  ] as const)("cancels navigation during a %s save before asking about other drafts", async (saving) => {
    const router = createMemoryRouter([{ path: "*" }], {
      initialEntries: ["/app/groups"],
    })
    try {
      const navigation = createDraftNavigation()
      const discard = vi.fn()
      const other = saving === "payment" ? "group" : "payment"
      navigation.register(other, { check: () => "discard", discard })
      const unregister = navigation.register(saving, {
        check: () => "locked",
        discard,
      })
      router.getBlocker("shell", navigation.shouldBlock)

      await router.navigate("/app")
      const blocker = router.state.blockers.get("shell")
      if (blocker?.state !== "blocked") {
        throw new Error("Expected navigation to stay blocked during save")
      }
      expect(navigation.prompt()).toBeNull()
      blocker.reset()
      expect(router.state.location.pathname).toBe("/app/groups")
      expect(discard).not.toHaveBeenCalled()

      unregister()
      await router.navigate("/app")
      expect(navigation.prompt()).toBe(other)
    } finally {
      router.dispose()
    }
  })
})

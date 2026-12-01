import type { Href } from "expo-router"
import { usePathname, useRouter } from "expo-router"
import { useEffect } from "react"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { inviteTokenFromPath, needsOnboarding } from "@/lib/onboarding"
import { clearPendingInvite } from "@/session/store"
import { useSession } from "@/session/use-session"

// One decision per launch: a person who leaves the flow mid-way (a failed
// completion, a swipe back) is not pulled into it again from the next screen.
let decided = false
// The invite a person already met the second step for, so finishing that step
// and landing on the join screen does not send them back into it.
let explainedInvite: string | null = null

const reset = (): void => {
  decided = false
  explainedInvite = null
}

// FirstRunGate sends a person who has not finished the first-run flow into it,
// and hands an invite link to the second step. It renders nothing: it watches
// the session and the route. Agent claims, the review account and OAuth returns
// never pass through it, because those people are complete.
export function FirstRunGate() {
  const router = useRouter()
  const pathname = usePathname()
  const session = useSession()
  const signedIn = session.token !== null
  const invite = session.pendingInvite
  const meQuery = useGetV1Me({ query: { enabled: signedIn, retry: false } })
  const me = successData(meQuery.data?.data)

  useEffect(() => {
    if (!signedIn) {
      reset()
    }
  }, [signedIn])

  // The sign-in screens own the session for a moment after a token arrives.
  // Waiting for the app itself keeps the flow from being pushed onto a screen
  // the protected stack is about to drop.
  const onAuthScreen =
    pathname.startsWith("/sign-in") ||
    pathname.startsWith("/review-sign-in") ||
    pathname.startsWith("/connect")

  useEffect(() => {
    if (!signedIn || onAuthScreen) {
      return
    }

    // An invite link is why the person is here, so they meet the second step
    // first and the join screen right after it.
    if (invite !== null) {
      if (me === null && !meQuery.isError) {
        return
      }
      decided = true
      void clearPendingInvite()
      if (me !== null && needsOnboarding(me)) {
        explainedInvite = invite
        router.replace(`/onboarding/about?invite=${invite}` as Href)
        return
      }
      router.replace(`/join/${invite}` as Href)
      return
    }

    if (decided || pathname.startsWith("/onboarding") || me === null) {
      return
    }
    decided = true
    if (needsOnboarding(me)) {
      // Pushed, not replaced: the app stays underneath, so finishing the flow
      // returns to it and a choice can replace only the flow's own screen.
      router.push("/onboarding" as Href)
    }
  }, [invite, me, meQuery.isError, onAuthScreen, pathname, router, signedIn])

  // An invite opened while the app is already signed in lands on the join
  // screen directly; an unfinished person still meets the second step first.
  const joinToken = inviteTokenFromPath(pathname)
  useEffect(() => {
    if (joinToken === null || me === null || !needsOnboarding(me)) {
      return
    }
    if (explainedInvite === joinToken) {
      return
    }
    explainedInvite = joinToken
    router.replace(`/onboarding/about?invite=${joinToken}` as Href)
  }, [joinToken, me, router])

  return null
}

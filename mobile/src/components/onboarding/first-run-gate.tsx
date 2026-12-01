import type { Href } from "expo-router"
import { usePathname, useRouter } from "expo-router"
import { useEffect, useRef } from "react"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  inviteTokenFromPath,
  needsOnboarding,
  shouldShowFlow,
} from "@/lib/onboarding"
import { useFinishOnboarding } from "@/session/onboarding"
import { clearOnboardingDone, keepPendingInvite } from "@/session/store"
import { useSession } from "@/session/use-session"

let decided = false

const reset = (): void => {
  decided = false
}

/** Sends a person who has not finished the flow into it, and an invite to its second step. */
export function FirstRunGate() {
  const router = useRouter()
  const pathname = usePathname()
  const session = useSession()
  const finish = useFinishOnboarding()
  const signedIn = session.token !== null
  const invite = session.pendingInvite
  const meQuery = useGetV1Me({ query: { enabled: signedIn, retry: false } })
  const me = successData(meQuery.data?.data)
  const flow = shouldShowFlow(me, session.onboardingDone, session.origin)

  useEffect(() => {
    if (!signedIn) {
      reset()
    }
  }, [signedIn])

  const retried = useRef<string | null>(null)
  useEffect(() => {
    if (me === null) {
      return
    }
    if (!needsOnboarding(me)) {
      clearOnboardingDone()
      return
    }
    if (
      session.onboardingDone?.personId !== me.id ||
      retried.current === me.id
    ) {
      return
    }
    retried.current = me.id
    finish(me)
  }, [finish, me, session.onboardingDone])

  const onAuthScreen =
    pathname.startsWith("/sign-in") ||
    pathname.startsWith("/review-sign-in") ||
    pathname.startsWith("/connect")

  useEffect(() => {
    if (!signedIn || onAuthScreen || pathname.startsWith("/onboarding")) {
      return
    }

    if (invite !== null) {
      if (me === null && !meQuery.isError) {
        return
      }
      if (me !== null && flow) {
        if (decided) {
          return
        }
        decided = true
        keepPendingInvite(invite)
        router.replace(`/onboarding/about?invite=${invite}` as Href)
        return
      }
      decided = true
      const join = `/join/${invite}`
      if (pathname !== join) {
        router.replace(join as Href)
      }
      return
    }

    if (decided || me === null) {
      return
    }
    decided = true
    if (flow) {
      router.push("/onboarding" as Href)
    }
  }, [
    flow,
    invite,
    me,
    meQuery.isError,
    onAuthScreen,
    pathname,
    router,
    signedIn,
  ])

  const joinToken = inviteTokenFromPath(pathname)
  useEffect(() => {
    if (joinToken === null || me === null || !flow || decided) {
      return
    }
    decided = true
    keepPendingInvite(joinToken)
    router.replace(`/onboarding/about?invite=${joinToken}` as Href)
  }, [flow, joinToken, me, router])

  return null
}

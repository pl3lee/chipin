import type { Href } from "expo-router"
import { useFocusEffect, usePathname, useRouter } from "expo-router"
import { useCallback, useRef } from "react"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import {
  completionPending,
  completionSent,
  firstRunAction,
  inviteTokenFromPath,
  needsOnboarding,
} from "@/lib/onboarding"
import { useFinishOnboarding } from "@/session/onboarding"
import {
  clearOnboardingDone,
  clearPendingSetupSkip,
  keepPendingInvite,
  recordSetupSkipped,
} from "@/session/store"
import { useSession } from "@/session/use-session"

/** Sends a person who has not finished the flow into it, and an invite to its second step. */
export function FirstRunGate() {
  const router = useRouter()
  const pathname = usePathname()
  const session = useSession()
  const finish = useFinishOnboarding()
  const signedIn = session.token !== null
  const invite = session.pendingInvite?.token ?? null
  const pendingPasted = session.pendingInvite?.pasted ?? null
  const pushPath = session.pendingPushPath
  const meQuery = useGetV1Me({ query: { enabled: signedIn, retry: false } })
  const me = successData(meQuery.data?.data)
  const decided = useRef(false)
  const joinToken = inviteTokenFromPath(pathname)

  // One decision for every screen: the invite effect and the join-token effect
  // disagreed on a cold start, and the introduction won over the join screen.
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) {
        decided.current = false
        return
      }
      const action = firstRunAction({
        decided: decided.current,
        done: session.onboardingDone,
        invite,
        joinToken,
        me,
        origin: session.origin,
        pathname,
        pushPath,
        signedIn,
      })

      switch (action.kind) {
        case "wait":
        case "none":
          return
        case "intro":
          decided.current = true
          router.push("/onboarding" as Href)
          return
        case "about":
          decided.current = true
          keepPendingInvite(
            action.invite === invite && session.pendingInvite
              ? session.pendingInvite
              : { pasted: null, token: action.invite }
          )
          router.replace(
            `/onboarding/about?invite=${action.invite}${pendingPasted && action.invite === invite ? `&pasted=${encodeURIComponent(pendingPasted)}` : ""}` as Href
          )
          return
        case "join":
          if (pendingPasted && action.invite === invite) {
            router.replace({
              params: { pasted: pendingPasted, token: action.invite },
              pathname: "/join/[token]",
            })
          } else {
            router.replace(`/join/${action.invite}` as Href)
          }
          return
        case "push":
          router.push(action.path as Href)
          return
      }
    }, [
      invite,
      pendingPasted,
      session.pendingInvite,
      joinToken,
      pushPath,
      me,
      pathname,
      router,
      session.onboardingDone,
      session.origin,
      signedIn,
    ])
  )

  // The finish call is sent once per launch, and only for the person the phone
  // recorded: a late answer must not clear another person's record.
  useFocusEffect(
    useCallback(() => {
      if (me === null) {
        return
      }
      if (session.pendingSetupSkip) {
        recordSetupSkipped(me.id)
        finish(me)
        clearPendingSetupSkip()
      }
      if (!needsOnboarding(me)) {
        clearOnboardingDone()
        return
      }
      const done = session.onboardingDone
      if (done === null) {
        return
      }
      if (
        completionPending({
          done,
          me,
          origin: session.origin,
          sent: completionSent(done),
        })
      ) {
        finish(me)
      }
    }, [
      finish,
      me,
      session.onboardingDone,
      session.origin,
      session.pendingSetupSkip,
    ])
  )

  return null
}

import { useQueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import type { Href } from "expo-router"
import { usePathname, useRouter } from "expo-router"
import { useCallback, useEffect, useRef } from "react"
import { AppState } from "react-native"

import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
  useGetV1Me,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { shouldShowFlow } from "@/lib/onboarding"
import {
  clearPendingPushPath,
  getSession,
  keepPendingPushPath,
} from "@/session/store"
import { useSession } from "@/session/use-session"

import { registerPushDeviceIfPermitted } from "./push-devices"
import { pushHref } from "./push-path"

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

const notificationPath = (data: unknown): string | null => {
  if (typeof data !== "object" || data === null) {
    return null
  }
  const path = (data as { path?: unknown }).path
  return typeof path === "string" ? path : null
}

const hrefFor = (data: unknown): string | null =>
  pushHref(notificationPath(data))

const GATE_PREFIXES = [
  "/sign-in",
  "/review-sign-in",
  "/connect",
  "/invite-server",
  "/onboarding",
  "/join",
] as const

export function PushNotifications() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const pathname = usePathname()
  const session = useSession()
  const launchResponseRead = useRef(false)
  const handled = useRef(new Set<string>())
  const meQuery = useGetV1Me({
    query: { enabled: session.token !== null, retry: false },
  })
  const me = successData(meQuery.data?.data)

  const open = useCallback(
    async (response: Notifications.NotificationResponse): Promise<void> => {
      const identifier = response.notification.request.identifier
      if (handled.current.has(identifier)) {
        return
      }
      const href = hrefFor(response.notification.request.content.data)
      if (href === null) {
        return
      }
      if (getSession().token === null) {
        await keepPendingPushPath(href)
        handled.current.add(identifier)
        return
      }
      handled.current.add(identifier)
      router.push(href as Href)
    },
    [router]
  )

  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityQueryKey(),
      })
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityUnreadCountQueryKey(),
      })
    })
    const responded = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        void open(response).catch(() => undefined)
      }
    )

    return () => {
      received.remove()
      responded.remove()
    }
  }, [open, queryClient])

  useEffect(() => {
    if (session.phase === "loading" || launchResponseRead.current) {
      return
    }
    launchResponseRead.current = true

    void Notifications.getLastNotificationResponseAsync()
      .then(async (response) => {
        if (response === null) {
          return
        }
        await open(response)
        await Notifications.clearLastNotificationResponseAsync().catch(
          () => undefined
        )
      })
      .catch(() => undefined)
  }, [open, session.phase])

  // A kept path opens only once the first-run gate has finished with this
  // person: signed in, the me answer in, and no introduction still owed.
  useEffect(() => {
    if (
      session.token === null ||
      session.pendingPushPath === null ||
      session.pendingInvite !== null ||
      me === null ||
      shouldShowFlow(me, session.onboardingDone, session.origin) ||
      GATE_PREFIXES.some((prefix) => pathname.startsWith(prefix))
    ) {
      return
    }
    const pending = session.pendingPushPath
    router.push(pending as Href)
    void clearPendingPushPath()
  }, [
    me,
    pathname,
    router,
    session.onboardingDone,
    session.origin,
    session.pendingInvite,
    session.pendingPushPath,
    session.token,
  ])

  useEffect(() => {
    if (session.token === null) {
      return
    }
    void registerPushDeviceIfPermitted()
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") {
        void registerPushDeviceIfPermitted()
      }
    })

    return () => {
      subscription.remove()
    }
  }, [session.token])

  return null
}

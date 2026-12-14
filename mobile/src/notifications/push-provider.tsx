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
import {
  clearPendingPushPath,
  getSession,
  keepPendingPushPath,
} from "@/session/store"
import { useSession } from "@/session/use-session"

import { registerPushDeviceIfPermitted } from "./push-devices"
import { pushHref, pushPathMatches } from "./push-path"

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

  // The path is always stored first; the first-run gate opens it after
  // sign-in, and it clears here once its destination is the current screen
  // on a session the server answers for.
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
      await keepPendingPushPath(href)
      handled.current.add(identifier)
      if (getSession().token !== null) {
        router.push(href as Href)
      }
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

  useEffect(() => {
    if (
      session.pendingPushPath !== null &&
      me !== null &&
      pushPathMatches(pathname, session.pendingPushPath)
    ) {
      void clearPendingPushPath()
    }
  }, [me, pathname, session.pendingPushPath])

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

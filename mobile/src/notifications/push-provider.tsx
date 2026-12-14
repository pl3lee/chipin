import { useQueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import type { Href } from "expo-router"
import { useRouter } from "expo-router"
import { useCallback, useEffect, useRef } from "react"
import { AppState } from "react-native"

import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
} from "@/generated/api/client"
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

const hrefFor = (data: unknown): Href | null => {
  const href = pushHref(notificationPath(data))
  return href === null ? null : (href as Href)
}

export function PushNotifications() {
  const queryClient = useQueryClient()
  const router = useRouter()
  const session = useSession()
  const launchResponseRead = useRef(false)
  const handled = useRef(new Set<string>())

  const open = useCallback(
    (response: Notifications.NotificationResponse) => {
      const identifier = response.notification.request.identifier
      if (handled.current.has(identifier)) {
        return
      }
      const href = hrefFor(response.notification.request.content.data)
      if (href === null) {
        return
      }
      handled.current.add(identifier)
      if (getSession().token === null) {
        keepPendingPushPath(href as string)
        return
      }
      router.push(href)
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
    const responded =
      Notifications.addNotificationResponseReceivedListener(open)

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
      .then((response) => {
        if (response === null) {
          return
        }
        open(response)
        void Notifications.clearLastNotificationResponseAsync().catch(
          () => undefined
        )
      })
      .catch(() => undefined)
  }, [open, session.phase])

  useEffect(() => {
    if (session.token === null || session.pendingPushPath === null) {
      return
    }
    const pending = session.pendingPushPath
    void clearPendingPushPath()
    router.push(pending as Href)
  }, [router, session.pendingPushPath, session.token])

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

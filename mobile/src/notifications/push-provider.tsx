import { useQueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import type { Href } from "expo-router"
import { useRouter } from "expo-router"
import { useEffect, useRef } from "react"

import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
} from "@/generated/api/client"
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
  const coldStartHandled = useRef(false)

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
        const href = hrefFor(response.notification.request.content.data)
        if (href !== null) {
          router.push(href)
        }
      }
    )

    return () => {
      received.remove()
      responded.remove()
    }
  }, [queryClient, router])

  useEffect(() => {
    if (session.token === null || coldStartHandled.current) {
      return
    }
    coldStartHandled.current = true

    void Notifications.getLastNotificationResponseAsync()
      .then((response) => {
        if (response === null) {
          return
        }
        const href = hrefFor(response.notification.request.content.data)
        if (href !== null) {
          router.push(href)
        }
      })
      .catch(() => undefined)
  }, [session.token, router])

  useEffect(() => {
    if (session.token === null) {
      return
    }
    void registerPushDeviceIfPermitted()
  }, [session.token])

  return null
}

import type { QueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import { AppState } from "react-native"

import {
  getGetV1ActivityQueryKey,
  getGetV1ActivityUnreadCountQueryKey,
} from "@/generated/api/client"
import { pushHref, pushPathAcked, pushPathMatches } from "@/lib/push-path"
import {
  clearPendingPushPath,
  keepPendingPushPath,
  type SessionState,
} from "@/session/store"

import { registerPushDeviceIfPermitted } from "./push-devices"

const notificationPath = (data: unknown): string | null => {
  if (typeof data !== "object" || data === null) {
    return null
  }
  const path = (data as { path?: unknown }).path
  return typeof path === "string" ? path : null
}

const hrefFor = (data: unknown): string | null =>
  pushHref(notificationPath(data))

export type PushNotificationsRuntimeProps = {
  me: object | null
  meUpdatedAt: number
  pathname: string | null
  queryClient: QueryClient
  refetchMe: () => Promise<unknown>
  session: Pick<SessionState, "pendingPushPath" | "phase" | "token">
}

export type PushNotificationsRuntime = {
  mount: (props: PushNotificationsRuntimeProps) => void
  unmount: () => void
  update: (props: PushNotificationsRuntimeProps) => void
}

export const createPushNotificationsRuntime = (): PushNotificationsRuntime => {
  let mounted = false
  let launchResponseRead = false
  const handled = new Set<string>()
  let ackRefetchFor: number | null = null
  let previous: PushNotificationsRuntimeProps | null = null
  let listenerQueryClient: QueryClient | null = null
  let received: ReturnType<
    typeof Notifications.addNotificationReceivedListener
  > | null = null
  let responded: ReturnType<
    typeof Notifications.addNotificationResponseReceivedListener
  > | null = null
  let appState: ReturnType<typeof AppState.addEventListener> | null = null
  let lastToken: string | null | undefined

  const open = async (
    response: Notifications.NotificationResponse
  ): Promise<void> => {
    const identifier = response.notification.request.identifier
    if (handled.has(identifier)) {
      return
    }
    const href = hrefFor(response.notification.request.content.data)
    if (href === null) {
      return
    }
    await keepPendingPushPath(href)
    handled.add(identifier)
  }

  const checkPending = (props: PushNotificationsRuntimeProps) => {
    const pending = props.session.pendingPushPath
    if (pending === null || props.pathname === null) {
      return
    }
    if (
      props.me !== null &&
      pushPathAcked(props.pathname, props.meUpdatedAt, pending)
    ) {
      void clearPendingPushPath()
      return
    }
    if (
      pushPathMatches(props.pathname, pending.path) &&
      ackRefetchFor !== pending.storedAt
    ) {
      ackRefetchFor = pending.storedAt
      void props.refetchMe()
    }
  }

  const syncListeners = (queryClient: QueryClient) => {
    if (received !== null && listenerQueryClient === queryClient) {
      return
    }
    received?.remove()
    responded?.remove()
    listenerQueryClient = queryClient
    received = Notifications.addNotificationReceivedListener(() => {
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityQueryKey(),
      })
      void queryClient.invalidateQueries({
        queryKey: getGetV1ActivityUnreadCountQueryKey(),
      })
    })
    responded = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        void open(response).catch(() => undefined)
      }
    )
  }

  const readLaunchResponse = (phase: SessionState["phase"]) => {
    if (phase === "loading" || launchResponseRead) {
      return
    }
    launchResponseRead = true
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
  }

  const syncPushDevice = (token: string | null) => {
    if (lastToken === token) {
      return
    }
    lastToken = token
    appState?.remove()
    appState = null
    if (token === null) {
      return
    }
    void registerPushDeviceIfPermitted()
    appState = AppState.addEventListener("change", (status) => {
      if (status === "active") {
        void registerPushDeviceIfPermitted()
      }
    })
  }

  const apply = (props: PushNotificationsRuntimeProps, initial: boolean) => {
    const prev = initial ? null : previous
    if (initial || prev === null || prev.queryClient !== props.queryClient) {
      syncListeners(props.queryClient)
    }
    if (
      initial ||
      prev === null ||
      prev.session.phase !== props.session.phase
    ) {
      readLaunchResponse(props.session.phase)
    }
    if (
      initial ||
      prev === null ||
      prev.me !== props.me ||
      prev.meUpdatedAt !== props.meUpdatedAt ||
      prev.pathname !== props.pathname ||
      prev.refetchMe !== props.refetchMe ||
      prev.session.pendingPushPath !== props.session.pendingPushPath
    ) {
      checkPending(props)
    }
    if (
      initial ||
      prev === null ||
      prev.session.token !== props.session.token
    ) {
      syncPushDevice(props.session.token)
    }
    previous = props
  }

  return {
    mount: (props) => {
      if (mounted) {
        return
      }
      mounted = true
      apply(props, true)
    },
    unmount: () => {
      if (!mounted) {
        return
      }
      mounted = false
      received?.remove()
      received = null
      responded?.remove()
      responded = null
      listenerQueryClient = null
      appState?.remove()
      appState = null
      lastToken = undefined
      previous = null
    },
    update: (props) => {
      if (mounted) {
        apply(props, false)
      }
    },
  }
}

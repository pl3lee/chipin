import { QueryClient } from "@tanstack/react-query"
import type * as Notifications from "expo-notifications"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mock = vi.hoisted(() => {
  const receivedListeners = new Set<() => void>()
  const responseListeners = new Set<(response: never) => void>()
  const appStateListeners = new Set<(status: string) => void>()
  return {
    appStateListeners,
    clearLastNotificationResponseAsync: vi.fn(async () => undefined),
    clearPendingPushPath: vi.fn(async () => undefined),
    getLastNotificationResponseAsync: vi.fn<
      () => Promise<Notifications.NotificationResponse | null>
    >(async () => null),
    keepPendingPushPath: vi.fn(async () => undefined),
    receivedListeners,
    registerPushDeviceIfPermitted: vi.fn(async () => undefined),
    responseListeners,
  }
})

vi.mock("@/session/store", () => ({
  clearPendingPushPath: mock.clearPendingPushPath,
  keepPendingPushPath: mock.keepPendingPushPath,
}))

vi.mock("./push-devices", () => ({
  registerPushDeviceIfPermitted: mock.registerPushDeviceIfPermitted,
}))

vi.mock("expo-notifications", () => ({
  addNotificationReceivedListener: (listener: () => void) => {
    mock.receivedListeners.add(listener)
    return {
      remove: () => {
        mock.receivedListeners.delete(listener)
      },
    }
  },
  addNotificationResponseReceivedListener: (
    listener: (response: never) => void
  ) => {
    mock.responseListeners.add(listener)
    return {
      remove: () => {
        mock.responseListeners.delete(listener)
      },
    }
  },
  clearLastNotificationResponseAsync: mock.clearLastNotificationResponseAsync,
  getLastNotificationResponseAsync: mock.getLastNotificationResponseAsync,
}))

vi.mock("react-native", () => ({
  AppState: {
    addEventListener: (_event: string, listener: (status: string) => void) => {
      mock.appStateListeners.add(listener)
      return {
        remove: () => {
          mock.appStateListeners.delete(listener)
        },
      }
    },
  },
}))

vi.mock("@/generated/api/client", () => ({
  getGetV1ActivityQueryKey: () => ["activity"],
  getGetV1ActivityUnreadCountQueryKey: () => ["activity-unread"],
}))

import {
  createPushNotificationsRuntime,
  type PushNotificationsRuntimeProps,
} from "./push-notifications"

const EXPENSE_ID = "0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90"
const EXPENSE_PATH = `/expense/${EXPENSE_ID}`

const responseFor = (
  identifier: string,
  path: string
): Notifications.NotificationResponse => ({
  actionIdentifier: "expo.modules.notifications.actions.DEFAULT",
  notification: {
    date: 1000,
    request: {
      content: {
        attachments: [],
        badge: null,
        body: null,
        categoryIdentifier: null,
        data: { path },
        launchImageName: null,
        sound: null,
        subtitle: null,
        threadIdentifier: null,
        title: null,
      },
      identifier,
      trigger: null,
    },
  },
})

const props = (
  queryClient: QueryClient,
  overrides: Partial<PushNotificationsRuntimeProps> = {}
): PushNotificationsRuntimeProps => ({
  me: null,
  meUpdatedAt: 0,
  pathname: "/",
  queryClient,
  refetchMe: vi.fn(async () => undefined),
  session: {
    pendingPushPath: null,
    phase: "ready",
    token: "session-token",
  },
  ...overrides,
})

const notifyResponse = (response: Notifications.NotificationResponse) => {
  for (const listener of mock.responseListeners) {
    listener(response as never)
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mock.appStateListeners.clear()
  mock.receivedListeners.clear()
  mock.responseListeners.clear()
  mock.getLastNotificationResponseAsync.mockResolvedValue(null)
})

describe("push notifications runtime", () => {
  it("registers native listeners and releases them on unmount", () => {
    const queryClient = new QueryClient()
    const invalidate = vi.spyOn(queryClient, "invalidateQueries")
    const runtime = createPushNotificationsRuntime()

    runtime.mount(props(queryClient))

    expect(mock.receivedListeners.size).toBe(1)
    expect(mock.responseListeners.size).toBe(1)
    expect(mock.appStateListeners.size).toBe(1)
    expect(mock.registerPushDeviceIfPermitted).toHaveBeenCalledTimes(1)
    expect(mock.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
    for (const listener of mock.receivedListeners) {
      listener()
    }
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["activity"] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["activity-unread"] })

    runtime.unmount()

    expect(mock.receivedListeners.size).toBe(0)
    expect(mock.responseListeners.size).toBe(0)
    expect(mock.appStateListeners.size).toBe(0)
  })

  it("reads a launch notification only once the session leaves loading", () => {
    const runtime = createPushNotificationsRuntime()
    const queryClient = new QueryClient()
    runtime.mount(
      props(queryClient, {
        session: { pendingPushPath: null, phase: "loading", token: null },
      })
    )
    expect(mock.getLastNotificationResponseAsync).not.toHaveBeenCalled()

    runtime.update(
      props(queryClient, {
        session: { pendingPushPath: null, phase: "ready", token: "session" },
      })
    )
    expect(mock.getLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
    runtime.unmount()
  })

  it("keeps one launch notification response once", async () => {
    mock.getLastNotificationResponseAsync.mockResolvedValue(
      responseFor("notification-1", EXPENSE_PATH)
    )
    const runtime = createPushNotificationsRuntime()
    runtime.mount(props(new QueryClient()))

    await vi.waitFor(() => {
      expect(mock.keepPendingPushPath).toHaveBeenCalledWith(EXPENSE_PATH)
      expect(mock.clearLastNotificationResponseAsync).toHaveBeenCalledTimes(1)
    })

    notifyResponse(responseFor("notification-1", EXPENSE_PATH))
    await Promise.resolve()
    expect(mock.keepPendingPushPath).toHaveBeenCalledTimes(1)
    runtime.unmount()
  })

  it("acks a matching path only after a fresh person answer", () => {
    const runtime = createPushNotificationsRuntime()
    const queryClient = new QueryClient()
    const refetchMe = vi.fn(async () => undefined)
    const pending = { path: EXPENSE_PATH, storedAt: 1000 }

    runtime.mount(
      props(queryClient, {
        me: {},
        meUpdatedAt: 500,
        pathname: EXPENSE_PATH,
        refetchMe,
        session: { pendingPushPath: pending, phase: "ready", token: "session" },
      })
    )
    expect(refetchMe).toHaveBeenCalledTimes(1)
    expect(mock.clearPendingPushPath).not.toHaveBeenCalled()

    runtime.update(
      props(queryClient, {
        me: {},
        meUpdatedAt: 2000,
        pathname: EXPENSE_PATH,
        refetchMe,
        session: { pendingPushPath: pending, phase: "ready", token: "session" },
      })
    )
    expect(mock.clearPendingPushPath).toHaveBeenCalledTimes(1)
    runtime.unmount()
  })

  it("fails closed for an unknown route while a path is pending", () => {
    const runtime = createPushNotificationsRuntime()
    const queryClient = new QueryClient()
    const refetchMe = vi.fn(async () => undefined)

    runtime.mount(
      props(queryClient, {
        me: {},
        meUpdatedAt: 2000,
        pathname: null,
        refetchMe,
        session: {
          pendingPushPath: { path: EXPENSE_PATH, storedAt: 1000 },
          phase: "ready",
          token: "session",
        },
      })
    )

    expect(mock.clearPendingPushPath).not.toHaveBeenCalled()
    expect(refetchMe).not.toHaveBeenCalled()
    runtime.unmount()
  })
})

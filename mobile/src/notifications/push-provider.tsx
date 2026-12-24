import { useQueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import { usePathname } from "expo-router"
import { Component } from "react"

import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useSession } from "@/session/use-session"

import {
  createPushNotificationsRuntime,
  type PushNotificationsRuntimeProps,
} from "./push-notifications"

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
})

class PushNotificationsLifecycle extends Component<PushNotificationsRuntimeProps> {
  private readonly runtime = createPushNotificationsRuntime()

  override componentDidMount(): void {
    this.runtime.mount(this.props)
  }

  override componentDidUpdate(): void {
    this.runtime.update(this.props)
  }

  override componentWillUnmount(): void {
    this.runtime.unmount()
  }

  override render(): null {
    return null
  }
}

export function PushNotifications() {
  const queryClient = useQueryClient()
  const pathname = usePathname()
  const session = useSession()
  const signedIn = session.token !== null
  const meQuery = useGetV1Me({
    query: { enabled: signedIn, retry: false },
  })
  const me = successData(meQuery.data?.data)

  return (
    <PushNotificationsLifecycle
      me={me}
      meUpdatedAt={meQuery.dataUpdatedAt}
      pathname={pathname || null}
      queryClient={queryClient}
      refetchMe={meQuery.refetch}
      session={session}
    />
  )
}

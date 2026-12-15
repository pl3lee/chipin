import { useRouter } from "expo-router"

import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import {
  ProfileForm,
  ProfileFormSkeleton,
} from "@/components/settings/profile-form"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function ProfileScreen() {
  const router = useRouter()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const me = successData(meQuery.data?.data)

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const refresh = usePullToRefresh([meQuery.refetch])
  const header = <ScreenHeader onBack={goBack} title="Profile" />

  if (me) {
    return <ProfileForm me={me} onBack={goBack} refresh={refresh} />
  }

  return (
    <Screen refresh={refresh}>
      {header}

      {meQuery.isLoading ? <ProfileFormSkeleton /> : null}

      {!meQuery.isLoading && meQuery.error ? (
        <ErrorNotice
          message={describeError(meQuery.error)}
          onRetry={refresh.retry}
        />
      ) : null}

      {!meQuery.isLoading && !me && !meQuery.error ? (
        <EmptyState
          actionLabel="Go back"
          body="Sign in again to change your profile."
          onAction={goBack}
          title="Your profile is not available"
        />
      ) : null}
    </Screen>
  )
}

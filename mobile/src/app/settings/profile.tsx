import { useRouter } from "expo-router"

import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { ProfileForm } from "@/components/settings/profile-form"
import { SkeletonList } from "@/components/skeleton"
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

  const { onRefresh, refreshing } = usePullToRefresh([meQuery.refetch])

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader onBack={goBack} title="Profile" />

      {meQuery.isLoading ? <SkeletonList rows={2} /> : null}

      {!meQuery.isLoading && meQuery.error ? (
        <ErrorNotice
          message={describeError(meQuery.error)}
          onRetry={onRefresh}
        />
      ) : null}

      {me ? <ProfileForm key={me.id} me={me} /> : null}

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

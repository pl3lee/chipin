import { useLocalSearchParams, useRouter } from "expo-router"
import { View } from "react-native"

import { EmptyState } from "@/components/empty-state"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { ExportSection } from "@/components/settings/export-section"
import { ImportSection } from "@/components/settings/import-section"
import { SkeletonList } from "@/components/skeleton"
import { useGetV1Groups } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"

export default function ImportExportScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ groupId?: string }>()
  const subscribed = useScreenSubscribed()
  const groupsQuery = useGetV1Groups(undefined, {
    query: { subscribed },
  })
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const initialGroupId =
    typeof params.groupId === "string" ? params.groupId : ""

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const { onRefresh, refreshing } = usePullToRefresh([groupsQuery.refetch])

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader onBack={goBack} title="Import & export" />

      {groupsQuery.isLoading ? <SkeletonList rows={2} /> : null}

      {!groupsQuery.isLoading && groupsQuery.error ? (
        <ErrorNotice
          message={describeError(groupsQuery.error)}
          onRetry={onRefresh}
        />
      ) : null}

      {!groupsQuery.isLoading && !groupsQuery.error && groups.length === 0 ? (
        <EmptyState
          actionLabel="New group"
          body="Imports land in a group, so create one first."
          onAction={() => router.push("/group/new")}
          title="No groups yet"
        />
      ) : null}

      {groups.length > 0 ? (
        <View style={{ gap: 20 }}>
          <ImportSection groups={groups} initialGroupId={initialGroupId} />
          <ExportSection
            groups={groups}
            initialGroupId={initialGroupId === "" ? undefined : initialGroupId}
          />
        </View>
      ) : null}
    </Screen>
  )
}

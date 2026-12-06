import { Ionicons } from "@expo/vector-icons"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useEffect, useState } from "react"

import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { ApproveDeviceSheet } from "@/components/settings/approve-device-sheet"
import { ConnectionsSection } from "@/components/settings/connections-section"
import { McpSection } from "@/components/settings/mcp-section"
import { SettingsGroup, SettingsRow } from "@/components/settings/rows"
import { useListV1OauthConnections } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { formatUserCode } from "@/lib/device-approval"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

export default function AgentsScreen() {
  const router = useRouter()
  const session = useSession()
  const { colors } = useTheme()
  const params = useLocalSearchParams<{ user_code?: string }>()
  const origin = session.origin ?? ""
  const subscribed = useScreenSubscribed()
  const connectionsQuery = useListV1OauthConnections({
    query: { subscribed },
  })
  const connections = successData(connectionsQuery.data?.data) ?? []

  const [approving, setApproving] = useState(false)
  const [prefill, setPrefill] = useState("")

  const linkedCode =
    typeof params.user_code === "string" ? formatUserCode(params.user_code) : ""

  // A chipin://device link lands here with the code on the URL, so opening the
  // approval sheet is the whole purpose of that link.
  useEffect(() => {
    if (linkedCode === "") {
      return
    }
    setPrefill(linkedCode)
    setApproving(true)
  }, [linkedCode])

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const openApproval = () => {
    setPrefill("")
    setApproving(true)
  }

  const { onRefresh, refreshing } = usePullToRefresh([connectionsQuery.refetch])

  return (
    <Screen onRefresh={onRefresh} refreshing={refreshing}>
      <ScreenHeader onBack={goBack} title="Agents" />

      {origin === "" ? null : <McpSection origin={origin} />}

      <SettingsGroup>
        <SettingsRow
          accessibilityHint="Opens the code field for an agent without a browser"
          detail="Enter the code an agent without a browser shows"
          label="Approve a device"
          onPress={openApproval}
          right={
            <Ionicons color={colors.muted} name="qr-code-outline" size={18} />
          }
        />
      </SettingsGroup>

      <ConnectionsSection
        connections={connections}
        error={connectionsQuery.error}
        isLoading={connectionsQuery.isLoading}
        onRetry={onRefresh}
      />

      <ApproveDeviceSheet
        initialCode={prefill}
        onClose={() => setApproving(false)}
        visible={approving}
      />
    </Screen>
  )
}

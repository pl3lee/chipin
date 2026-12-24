import { Ionicons } from "@expo/vector-icons"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"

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

  const linkedCode =
    typeof params.user_code === "string" ? formatUserCode(params.user_code) : ""
  const [approval, setApproval] = useState(() => ({
    open: linkedCode !== "",
    prefill: linkedCode,
    seenCode: linkedCode,
  }))

  // A chipin://device link lands here with the code on the URL, so opening the
  // approval sheet is the whole purpose of that link.
  if (approval.seenCode !== linkedCode) {
    setApproval({
      open: linkedCode === "" ? approval.open : true,
      prefill: linkedCode === "" ? approval.prefill : linkedCode,
      seenCode: linkedCode,
    })
  }

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const openApproval = () => {
    setApproval((current) => ({ ...current, open: true, prefill: "" }))
  }

  const refresh = usePullToRefresh([connectionsQuery.refetch])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader onBack={goBack} title="Agents" />

      {origin === "" ? null : <McpSection origin={origin} />}

      <SettingsGroup>
        <SettingsRow
          accessibilityHint="Opens the code field for an agent without a browser"
          detail="Scan a QR code or enter a device code"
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
        onRetry={refresh.retry}
      />

      <ApproveDeviceSheet
        initialCode={approval.prefill}
        onClose={() => setApproval((current) => ({ ...current, open: false }))}
        visible={approval.open}
      />
    </Screen>
  )
}

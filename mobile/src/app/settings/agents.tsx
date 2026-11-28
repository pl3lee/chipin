import { useRouter } from "expo-router"
import { View } from "react-native"

import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { ApiKeysSection } from "@/components/settings/api-keys-section"
import { McpSection } from "@/components/settings/mcp-section"
import { useSession } from "@/session/use-session"

export default function AgentsScreen() {
  const router = useRouter()
  const session = useSession()
  const origin = session.origin ?? ""

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  return (
    <Screen>
      <ScreenHeader onBack={goBack} title="Agents & API keys" />

      <View style={{ gap: 20 }}>
        <ApiKeysSection />
        {origin === "" ? null : <McpSection origin={origin} />}
      </View>
    </Screen>
  )
}

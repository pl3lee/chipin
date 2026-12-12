import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { ScrollView, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { FlowBack } from "@/components/onboarding/flow-back"
import { useTarget } from "@/components/onboarding/target"
import { contentColumn } from "@/components/screen"
import { AppText } from "@/components/text"
import type { OnboardingTarget } from "@/lib/onboarding"
import { askPushPermission } from "@/notifications/push-devices"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const START: OnboardingTarget = { kind: "push", path: "/onboarding/start" }

export default function NotificationsScreen() {
  const { colors } = useTheme()
  const target = useTarget()
  const [asking, setAsking] = useState(false)

  const ask = async () => {
    setAsking(true)
    try {
      await askPushPermission()
    } finally {
      setAsking(false)
    }
    target(START)
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ScrollView
        contentContainerStyle={{
          ...contentColumn,
          flexGrow: 1,
          gap: 20,
          paddingBottom: 32,
          paddingHorizontal: 20,
          paddingTop: 8,
        }}
      >
        <FlowBack onPress={() => target({ kind: "back" })} />

        <View
          style={{
            flexGrow: 1,
            gap: 20,
            justifyContent: "center",
            paddingBottom: 24,
          }}
        >
          <View style={{ gap: 12 }}>
            <View
              style={{
                alignItems: "center",
                backgroundColor: colors.accentSoft,
                borderRadius: radii.card,
                height: 56,
                justifyContent: "center",
                width: 56,
              }}
            >
              <Ionicons
                color={colors.accent}
                name="notifications-outline"
                size={26}
              />
            </View>
            <View style={{ gap: 8 }}>
              <AppText variant="display">Get notified</AppText>
              <AppText tone="muted">
                Know when someone adds an expense with you, pays you, or
                comments. You can change this in Settings at any time.
              </AppText>
            </View>
          </View>

          <View style={{ gap: 10 }}>
            <Button
              disabled={asking}
              label="Turn on notifications"
              onPress={() => void ask()}
            />
            <Button
              disabled={asking}
              label="Not now"
              onPress={() => target(START)}
              variant="ghost"
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

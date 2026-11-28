import type { ReactNode } from "react"
import type { StyleProp, ViewStyle } from "react-native"
import { RefreshControl, ScrollView } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { useTheme } from "@/theme/use-theme"

export function Screen({
  children,
  contentStyle,
  onRefresh,
  refreshing = false,
}: {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  onRefresh?: () => void
  refreshing?: boolean
}) {
  const { colors } = useTheme()
  const content = [
    { gap: 20, paddingBottom: 40, paddingHorizontal: 20, paddingTop: 8 },
    contentStyle,
  ]

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? (
            <RefreshControl
              colors={[colors.accent]}
              onRefresh={onRefresh}
              refreshing={refreshing}
              tintColor={colors.accent}
            />
          ) : undefined
        }
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  )
}

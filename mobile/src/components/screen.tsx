import type { ReactNode } from "react"
import type { StyleProp, ViewStyle } from "react-native"
import { RefreshControl, ScrollView, View } from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"

import { useKeyboardHeight } from "@/components/keyboard"
import { useTheme } from "@/theme/use-theme"

// Long-form screens keep a readable measure on tablets instead of stretching a
// phone column across the whole display.
export const CONTENT_MAX_WIDTH = 640

export const contentColumn = {
  alignSelf: "center",
  maxWidth: CONTENT_MAX_WIDTH,
  width: "100%",
} as const

export function ContentColumn({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  return <View style={[contentColumn, style]}>{children}</View>
}

export function Screen({
  children,
  contentStyle,
  footer,
  onRefresh,
  refreshing = false,
}: {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  /** A fixed bar under the scroll, for a form's one primary action. */
  footer?: ReactNode
  onRefresh?: () => void
  refreshing?: boolean
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      {/* Edge-to-edge Android paints the keyboard over the window, so the screen
          pads by the height the keyboard reports instead of guessing a frame. */}
      <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          style={{ flex: 1 }}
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
          <View
            style={[
              contentColumn,
              {
                flexGrow: 1,
                gap: 20,
                paddingBottom: 40 + insets.bottom,
                paddingHorizontal: 20,
                paddingTop: 8,
              },
              contentStyle,
            ]}
          >
            {children}
          </View>
        </ScrollView>
        {footer ? (
          <View
            style={{
              flexShrink: 0,
              paddingBottom: keyboardHeight > 0 ? 0 : insets.bottom,
            }}
          >
            {footer}
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  )
}

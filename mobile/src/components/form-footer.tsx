import type { ReactNode } from "react"
import type { StyleProp, ViewStyle } from "react-native"
import { View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { useKeyboardHeight } from "@/components/keyboard"
import { contentColumn } from "@/components/screen"
import { useTheme } from "@/theme/use-theme"

/**
 * The pinned action bar for a form screen: one primary button (and at most one
 * ghost way out) that stays above the keyboard and the gesture area while the
 * fields scroll behind it. Pass it to Screen's footer prop and keep field
 * validation next to its field.
 */
export function FormFooter({
  children,
  style,
}: {
  children: ReactNode
  style?: StyleProp<ViewStyle>
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()

  return (
    <View
      style={[
        {
          backgroundColor: colors.page,
          borderTopColor: colors.border,
          borderTopWidth: 1,
          paddingBottom: keyboardHeight > 0 ? 12 : insets.bottom + 12,
          paddingHorizontal: 20,
          paddingTop: 12,
        },
        style,
      ]}
    >
      <View style={[contentColumn, { gap: 10 }]}>{children}</View>
    </View>
  )
}

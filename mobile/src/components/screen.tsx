import type { ComponentRef, ReactNode, RefObject } from "react"
import { useState } from "react"
import type { LayoutChangeEvent, StyleProp, ViewStyle } from "react-native"
import { ScrollView, View } from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"

import { useKeyboardHeight } from "@/components/keyboard"
import type { PullToRefresh } from "@/lib/use-pull-to-refresh"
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
  refresh,
  scrollRef,
}: {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  footer?: ReactNode
  refresh?: PullToRefresh
  // A form can pass its own scroll handle to bring a focused field into view.
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()
  const [footerHeight, setFooterHeight] = useState(0)

  const measureFooter = (event: LayoutChangeEvent) => {
    setFooterHeight(event.nativeEvent.layout.height)
  }

  // The scroll needs the keyboard and footer heights as bottom padding so a
  // focused field near the end can travel up above both of them.
  const bottomPadding =
    40 + insets.bottom + keyboardHeight + (footer ? footerHeight : 0)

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
          key={refresh?.scrollKey}
          keyboardShouldPersistTaps="handled"
          ref={scrollRef}
          style={{ flex: 1 }}
          refreshControl={refresh?.control}
        >
          <View
            style={[
              contentColumn,
              {
                flexGrow: 1,
                gap: 20,
                paddingHorizontal: 20,
                paddingTop: 8,
              },
              { paddingBottom: bottomPadding },
              contentStyle,
            ]}
          >
            {children}
          </View>
        </ScrollView>
        {footer ? (
          <View collapsable={false} onLayout={measureFooter}>
            {footer}
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  )
}

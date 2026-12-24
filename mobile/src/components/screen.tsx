import { useCurrentRouteInfo, usePathname } from "expo-router"
import type { ComponentRef, ReactNode, RefObject } from "react"
import { useState } from "react"
import type { LayoutChangeEvent, StyleProp, ViewStyle } from "react-native"
import { Platform, ScrollView, View } from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"

import { useKeyboardHeight } from "@/components/keyboard"
import type { PullToRefresh } from "@/lib/use-pull-to-refresh"
import { spacing } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

// Long-form screens keep a readable measure on tablets instead of stretching a
// phone column across the whole display.
export const CONTENT_MAX_WIDTH = 640

export const TAB_BAR_HEIGHT = 49
const FLOATING_FOOTER_GAP = 12

const TAB_ROUTES: ReadonlySet<string> = new Set([
  "/",
  "/activity",
  "/friends",
  "/groups",
  "/settings",
])

export const isTabRoute = (pathname: string): boolean =>
  TAB_ROUTES.has(pathname)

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
  floatingFooter,
  header,
  refresh,
  scrollRef,
}: {
  children: ReactNode
  contentStyle?: StyleProp<ViewStyle>
  footer?: ReactNode
  floatingFooter?: ReactNode
  // Rendered above the scroll body, so a short form keeps its title and back
  // action in view while the keyboard is up and the body scrolls to a field.
  header?: ReactNode
  refresh?: PullToRefresh
  // A form can pass its own scroll handle to bring a focused field into view.
  scrollRef?: RefObject<ComponentRef<typeof ScrollView> | null>
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const pathname = usePathname()
  const currentRoute = useCurrentRouteInfo()
  const keyboardHeight = useKeyboardHeight()
  const [footerHeight, setFooterHeight] = useState(0)
  const [floatingFooterHeight, setFloatingFooterHeight] = useState(0)

  const measureFooter = (event: LayoutChangeEvent) => {
    setFooterHeight(event.nativeEvent.layout.height)
  }
  const measureFloatingFooter = (event: LayoutChangeEvent) => {
    setFloatingFooterHeight(event.nativeEvent.layout.height)
  }

  const onTabRoute = isTabRoute(pathname)
  const iosTabRoute = Platform.OS === "ios" && onTabRoute
  const androidTabRoute =
    Platform.OS === "android" &&
    currentRoute !== undefined &&
    isTabRoute(currentRoute.pathname)

  // The scroll needs the keyboard and footer heights as bottom padding so a
  // focused field near the end can travel up above both of them. Every iOS
  // native tab wrapper provides insets.bottom for its tab bar because automatic
  // content inset adjustment is disabled on the triggers; Android's JS tab bar
  // also floats over the last row and adds its own height.
  const bottomPadding =
    40 +
    insets.bottom +
    keyboardHeight +
    (footer ? footerHeight : 0) +
    (floatingFooter
      ? floatingFooterHeight + FLOATING_FOOTER_GAP + spacing.lg
      : 0) +
    (onTabRoute && Platform.OS !== "ios" ? TAB_BAR_HEIGHT : 0)

  return (
    <SafeAreaView
      edges={androidTabRoute ? ["left", "right"] : ["top", "left", "right"]}
      style={{
        backgroundColor: colors.page,
        flex: 1,
        paddingTop: androidTabRoute ? insets.top : undefined,
      }}
    >
      <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
        {header ? (
          <View
            style={[
              contentColumn,
              {
                gap: 20,
                paddingBottom: 20,
                paddingHorizontal: 20,
                paddingTop: 8,
              },
            ]}
          >
            {header}
          </View>
        ) : null}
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
        {floatingFooter ? (
          <View
            collapsable={false}
            onLayout={measureFloatingFooter}
            pointerEvents="box-none"
            style={{
              bottom: iosTabRoute
                ? FLOATING_FOOTER_GAP + insets.bottom
                : FLOATING_FOOTER_GAP,
              position: "absolute",
              right: 0,
              left: 0,
              zIndex: 2,
            }}
          >
            {floatingFooter}
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  )
}

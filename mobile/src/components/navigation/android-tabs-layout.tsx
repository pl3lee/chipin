import { Ionicons } from "@expo/vector-icons"
import { Tabs } from "expo-router/js-tabs"
import { useWindowDimensions, View } from "react-native"

import { AppText } from "@/components/text"
import { useTheme } from "@/theme/use-theme"

import { AndroidAccountTabIcon } from "./android-account-tab-icon"
import { TAB_LABELS } from "./tabs"
import { useTabsBadge } from "./use-tabs-badge"

export function AndroidJsTabsLayout() {
  const { colors, fonts } = useTheme()
  const { width } = useWindowDimensions()
  // On a tablet the five tabs stay a cluster in the middle instead of spreading
  // across the whole width.
  const barInset = Math.max(0, Math.floor((width - 640) / 2))
  const { sync, unread } = useTabsBadge()

  return (
    <View style={{ flex: 1 }}>
      {sync}
      <Tabs
        screenOptions={{
          headerShown: false,
          // The label is drawn here so the active tab keeps the accent tint on
          // every screen size.
          tabBarLabel: ({ children, focused }) => (
            <AppText
              maxFontSizeMultiplier={1.15}
              numberOfLines={1}
              style={{
                fontFamily: fonts.bodyMedium,
                fontSize: 12,
              }}
              tone={focused ? "accent" : "muted"}
            >
              {children}
            </AppText>
          ),
          tabBarActiveTintColor: colors.accent,
          tabBarInactiveTintColor: colors.muted,
          tabBarStyle: {
            backgroundColor: colors.page,
            borderTopColor: colors.border,
            paddingHorizontal: barInset,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                color={typeof color === "string" ? color : colors.muted}
                name="home-outline"
                size={size}
              />
            ),
            title: TAB_LABELS.home,
          }}
        />
        <Tabs.Screen
          name="groups"
          options={{
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                color={typeof color === "string" ? color : colors.muted}
                name="people-outline"
                size={size}
              />
            ),
            title: TAB_LABELS.groups,
          }}
        />
        <Tabs.Screen
          name="friends"
          options={{
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                color={typeof color === "string" ? color : colors.muted}
                name="person-outline"
                size={size}
              />
            ),
            title: TAB_LABELS.friends,
          }}
        />
        <Tabs.Screen
          name="activity"
          options={{
            tabBarBadge: unread > 0 ? unread : undefined,
            tabBarBadgeStyle: {
              backgroundColor: colors.accent,
              color: colors.onAccent,
              fontFamily: fonts.bodyMedium,
              fontSize: 11,
            },
            tabBarButtonTestID: "activity-tab",
            tabBarIcon: ({ color, size }) => (
              <Ionicons
                color={typeof color === "string" ? color : colors.muted}
                name="pulse-outline"
                size={size}
              />
            ),
            title: TAB_LABELS.activity,
          }}
        />
        <Tabs.Screen
          name="settings"
          options={{
            tabBarButtonTestID: "account-tab",
            tabBarIcon: ({ color, size }) => (
              <AndroidAccountTabIcon
                color={typeof color === "string" ? color : colors.muted}
                size={size}
              />
            ),
            title: TAB_LABELS.account,
          }}
        />
      </Tabs>
    </View>
  )
}

import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import * as Notifications from "expo-notifications"
import { Tabs } from "expo-router/js-tabs"
import { useEffect } from "react"
import { Platform, useWindowDimensions } from "react-native"

import { AppText } from "@/components/text"
import { useGetV1ActivityUnreadCount } from "@/generated/api/client"
import { unreadCountQueryFn } from "@/lib/activity-reads"
import { successData } from "@/lib/api-response"
import { useTheme } from "@/theme/use-theme"

export default function TabsLayout() {
  const { colors, fonts } = useTheme()
  const { width } = useWindowDimensions()
  // On a tablet the five tabs stay a cluster in the middle instead of spreading
  // across the whole width.
  const barInset = Math.max(0, Math.floor((width - 640) / 2))
  const queryClient = useQueryClient()
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: {
      queryFn: unreadCountQueryFn(queryClient),
      refetchInterval: 60_000,
      refetchOnWindowFocus: true,
    },
  })
  const unreadCount = successData(unreadQuery.data?.data)?.count
  const unread = unreadCount ?? 0

  useEffect(() => {
    if (unreadCount === undefined) {
      return
    }
    Notifications.setBadgeCountAsync(unreadCount).catch(() => undefined)
  }, [unreadCount])

  return (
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
              fontSize: Platform.OS === "ios" ? 11 : 12,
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
          title: "Home",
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
          title: "Groups",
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
          title: "Friends",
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
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              color={typeof color === "string" ? color : colors.muted}
              name="pulse-outline"
              size={size}
            />
          ),
          title: "Activity",
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          tabBarIcon: ({ color, size }) => (
            <Ionicons
              color={typeof color === "string" ? color : colors.muted}
              name="settings-outline"
              size={size}
            />
          ),
          title: "Settings",
        }}
      />
    </Tabs>
  )
}

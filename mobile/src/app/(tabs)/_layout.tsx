import { Ionicons } from "@expo/vector-icons"
import { Tabs } from "expo-router/js-tabs"
import { Platform } from "react-native"

import { useGetV1ActivityUnreadCount } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { useTheme } from "@/theme/use-theme"

export default function TabsLayout() {
  const { colors, fonts } = useTheme()
  const unreadQuery = useGetV1ActivityUnreadCount({
    query: { refetchInterval: 60_000, refetchOnWindowFocus: true },
  })
  const unread = successData(unreadQuery.data?.data)?.count ?? 0

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: {
          fontFamily: fonts.bodyMedium,
          fontSize: Platform.OS === "ios" ? 11 : 12,
        },
        tabBarStyle: {
          backgroundColor: colors.page,
          borderTopColor: colors.border,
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

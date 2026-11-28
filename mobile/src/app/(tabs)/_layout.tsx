import { Ionicons } from "@expo/vector-icons"
import { Tabs } from "expo-router/js-tabs"
import { Platform } from "react-native"

import { useTheme } from "@/theme/use-theme"

export default function TabsLayout() {
  const { colors, fonts } = useTheme()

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

import { Stack } from "expo-router"

import { useTheme } from "@/theme/use-theme"

export default function OnboardingLayout() {
  const { colors } = useTheme()

  return (
    <Stack
      screenOptions={{
        contentStyle: { backgroundColor: colors.page },
        headerShown: false,
      }}
    />
  )
}

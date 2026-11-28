import { BricolageGrotesque_600SemiBold } from "@expo-google-fonts/bricolage-grotesque/600SemiBold"
import { Geist_400Regular } from "@expo-google-fonts/geist/400Regular"
import { Geist_500Medium } from "@expo-google-fonts/geist/500Medium"
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono/400Regular"
import { GeistMono_500Medium } from "@expo-google-fonts/geist-mono/500Medium"
import { QueryClientProvider } from "@tanstack/react-query"
import { useFonts } from "expo-font"
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router"
import * as SplashScreen from "expo-splash-screen"
import { StatusBar } from "expo-status-bar"
import { useEffect } from "react"
import { useColorScheme } from "react-native"

import { queryClient } from "@/api/query-client"
import { LoadingScreen } from "@/components/skeleton"
import { SessionProvider } from "@/session/provider"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

void SplashScreen.preventAutoHideAsync()

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    BricolageGrotesque_600SemiBold,
    Geist_400Regular,
    Geist_500Medium,
    GeistMono_400Regular,
    GeistMono_500Medium,
  })

  useEffect(() => {
    if (fontsLoaded || fontError) {
      void SplashScreen.hideAsync()
    }
  }, [fontError, fontsLoaded])

  if (!fontsLoaded && !fontError) {
    return null
  }

  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <RootNavigator />
      </SessionProvider>
    </QueryClientProvider>
  )
}

function RootNavigator() {
  const session = useSession()
  const scheme = useColorScheme() === "dark" ? "dark" : "light"
  const { colors } = useTheme()
  const base = scheme === "dark" ? DarkTheme : DefaultTheme
  const theme = {
    ...base,
    colors: {
      ...base.colors,
      background: colors.page,
      border: colors.border,
      card: colors.page,
      primary: colors.accent,
      text: colors.ink,
    },
  }

  return (
    <ThemeProvider value={theme}>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      {session.phase === "loading" ? (
        <LoadingScreen />
      ) : (
        <Stack
          screenOptions={{
            contentStyle: { backgroundColor: colors.page },
            headerShown: false,
          }}
        >
          <Stack.Protected guard={session.origin === null}>
            <Stack.Screen name="connect" />
          </Stack.Protected>
          <Stack.Protected
            guard={session.origin !== null && session.token === null}
          >
            <Stack.Screen name="sign-in" />
          </Stack.Protected>
          <Stack.Protected
            guard={session.origin !== null && session.token !== null}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="group/[id]/index" />
            <Stack.Screen
              name="group/[id]/expense"
              options={{
                animation: "slide_from_bottom",
                presentation: "modal",
              }}
            />
          </Stack.Protected>
        </Stack>
      )}
    </ThemeProvider>
  )
}

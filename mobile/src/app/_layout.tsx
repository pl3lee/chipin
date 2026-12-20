import { Ionicons } from "@expo/vector-icons"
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
import { useLayoutEffect } from "react"
import { useColorScheme } from "react-native"
import { queryClient } from "@/api/query-client"
import { startQueryEnvironment } from "@/api/query-environment"
import { TelemetryProvider } from "@/telemetry/telemetry"
import "@/lib/build-commit"
import { KeyboardFrameRoot } from "@/components/keyboard"
import { FirstRunGate } from "@/components/onboarding/first-run-gate"
import { LoadingScreen } from "@/components/skeleton"
import { ToastProvider } from "@/components/toast"
import { PushNotifications } from "@/notifications/push-provider"
import { startSessionLifecycle } from "@/session/lifecycle"
import { SessionProvider } from "@/session/provider"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

void SplashScreen.preventAutoHideAsync()
// Once for the app: a phone has no window events, so the query managers read
// the network and AppState instead.
startQueryEnvironment()
// Once for the app: hydrate the stored session and register the 401 path
// before the first request.
startSessionLifecycle()

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    BricolageGrotesque_600SemiBold,
    Geist_400Regular,
    Geist_500Medium,
    GeistMono_400Regular,
    GeistMono_500Medium,
  })

  // Commit-time UI work: hide the splash in the same commit that first has
  // the app's fonts, so it never covers or lags behind the first screen.
  useLayoutEffect(() => {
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
        <ToastProvider>
          <KeyboardFrameRoot>
            <RootNavigator />
          </KeyboardFrameRoot>
        </ToastProvider>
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
      <TelemetryProvider />
      <FirstRunGate />
      <PushNotifications />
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
            <Stack.Screen name="email-sign-in" />
            <Stack.Screen name="email-sign-in-code" />
          </Stack.Protected>
          <Stack.Protected
            guard={session.origin !== null && session.token !== null}
          >
            <Stack.Screen name="(tabs)" />
            <Stack.Screen
              name="onboarding"
              options={{ gestureEnabled: false }}
            />
            <Stack.Screen name="convert" options={{ presentation: "modal" }} />
            <Stack.Screen name="device" />
            <Stack.Screen name="conversion/[id]" />
            <Stack.Screen name="conversion/expense/[expenseId]" />
            <Stack.Screen
              name="expense/new"
              options={{ gestureEnabled: false, presentation: "modal" }}
            />
            <Stack.Screen name="expense/[id]/index" />
            <Stack.Screen
              name="expense/[id]/edit"
              options={{ gestureEnabled: false, presentation: "modal" }}
            />
            <Stack.Screen name="expenses" />
            <Stack.Screen name="friend/[id]" />
            <Stack.Screen
              name="settle-up"
              options={{ presentation: "modal" }}
            />
            <Stack.Screen
              name="group/new"
              options={{ presentation: "modal" }}
            />
            <Stack.Screen name="group/[id]/index" />
            <Stack.Screen name="group/[id]/balances" />
            <Stack.Screen name="group/[id]/settings" />
            <Stack.Screen
              name="join/index"
              options={{ presentation: "modal" }}
            />
            <Stack.Screen
              name="join/[token]"
              options={{ gestureEnabled: false, presentation: "card" }}
            />
            <Stack.Screen name="settings/profile" />
            <Stack.Screen name="settings/recurring" />
            <Stack.Screen name="settings/import-export" />
            <Stack.Screen name="settings/agents" />
            <Stack.Screen name="settings/sign-in-methods" />
            <Stack.Screen name="settings/email-connect" />
            <Stack.Screen name="settings/notifications" />
            <Stack.Screen name="settings/delete-account" />
          </Stack.Protected>
          <Stack.Screen name="invite-server" />
        </Stack>
      )}
    </ThemeProvider>
  )
}

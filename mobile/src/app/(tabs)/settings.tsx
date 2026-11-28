import Constants from "expo-constants"
import { Alert, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

export default function SettingsScreen() {
  const session = useSession()
  const actions = useSessionActions()
  const { colors } = useTheme()
  const meQuery = useGetV1Me()
  const me = successData(meQuery.data?.data)
  const origin = session.origin ?? ""

  const confirmChangeServer = () => {
    Alert.alert(
      "Change server?",
      "You will be signed out and this device will forget the server.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void actions.changeServer(),
          style: "destructive",
          text: "Change server",
        },
      ]
    )
  }

  const confirmSignOut = () => {
    Alert.alert("Sign out?", "You can sign in again with the same server.", [
      { style: "cancel", text: "Cancel" },
      {
        onPress: () => void actions.signOut(),
        style: "destructive",
        text: "Sign out",
      },
    ])
  }

  return (
    <Screen>
      <ScreenHeader title="Settings" />

      <View style={{ gap: 8 }}>
        <AppText variant="heading">Server</AppText>
        <View
          style={{
            backgroundColor: colors.card,
            borderColor: colors.border,
            borderRadius: 12,
            borderWidth: 1,
            gap: 12,
            padding: 16,
          }}
        >
          <View style={{ gap: 2 }}>
            <AppText variant="body">{serverHost(origin)}</AppText>
            <AppText tone="muted" variant="caption">
              {origin}
            </AppText>
          </View>
          <Button
            label="Change server"
            onPress={confirmChangeServer}
            variant="secondary"
          />
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <AppText variant="heading">Signed in</AppText>
        {meQuery.isLoading ? <SkeletonList rows={1} /> : null}
        {meQuery.error ? (
          <ErrorNotice message={describeError(meQuery.error)} />
        ) : null}
        {me ? (
          <View
            style={{
              alignItems: "center",
              backgroundColor: colors.card,
              borderColor: colors.border,
              borderRadius: 12,
              borderWidth: 1,
              flexDirection: "row",
              gap: 12,
              padding: 16,
            }}
          >
            <Avatar
              id={me.id}
              isPlaceholder={me.is_placeholder}
              name={me.name}
              size={44}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="heading">{me.name}</AppText>
              {me.email ? (
                <AppText tone="muted" variant="small">
                  {me.email}
                </AppText>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      <Button label="Sign out" onPress={confirmSignOut} variant="destructive" />

      <AppText tone="muted" variant="caption">
        ChipIn for mobile {Constants.expoConfig?.version ?? "0.1.0"}
      </AppText>
    </Screen>
  )
}

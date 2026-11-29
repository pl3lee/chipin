import Constants from "expo-constants"
import { useRouter } from "expo-router"
import { Alert } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { SettingsGroup, SettingsRow } from "@/components/settings/rows"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { useGetV1Me } from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { serverHost } from "@/lib/server-url"
import { useSessionActions } from "@/session/provider"
import { useSession } from "@/session/use-session"

export default function SettingsScreen() {
  const router = useRouter()
  const session = useSession()
  const actions = useSessionActions()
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
          onPress: () => {
            void actions
              .changeServer()
              .then(() => router.replace("/connect?ownServer=1"))
          },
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
    <Screen
      onRefresh={() => void meQuery.refetch()}
      refreshing={meQuery.isFetching}
    >
      <ScreenHeader title="Settings" />

      {meQuery.isLoading ? <SkeletonList rows={1} /> : null}

      {me ? (
        <SettingsGroup>
          <SettingsRow
            accessibilityHint="Opens your profile"
            detail={me.email ?? "No email on this account"}
            label={me.name}
            leading={
              <Avatar
                id={me.id}
                isPlaceholder={me.is_placeholder}
                name={me.name}
                size={40}
              />
            }
            onPress={() => router.push("/settings/profile")}
          />
        </SettingsGroup>
      ) : null}

      {meQuery.error ? (
        <ErrorNotice
          message={describeError(meQuery.error)}
          onRetry={() => void meQuery.refetch()}
        />
      ) : null}

      <SettingsGroup>
        <SettingsRow
          detail="Schedules that create expenses for you"
          label="Recurring expenses"
          onPress={() => router.push("/settings/recurring")}
        />
        <SettingsRow
          detail="Splitwise import and CSV export"
          label="Import & export"
          onPress={() => router.push("/settings/import-export")}
        />
        <SettingsRow
          detail="Keys and MCP setup for your agents"
          label="Agents & API keys"
          onPress={() => router.push("/settings/agents")}
        />
      </SettingsGroup>

      <SettingsGroup title="Server">
        <SettingsRow detail={origin} label={serverHost(origin)} />
        <SettingsRow
          accessibilityHint="Signs out and forgets this server"
          label="Change server"
          onPress={confirmChangeServer}
        />
      </SettingsGroup>

      <Button label="Sign out" onPress={confirmSignOut} variant="destructive" />

      <AppText tone="muted" variant="caption">
        ChipIn for mobile {Constants.expoConfig?.version ?? "0.1.0"}
      </AppText>
    </Screen>
  )
}

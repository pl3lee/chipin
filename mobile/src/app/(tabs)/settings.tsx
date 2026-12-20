import { friendlyErrorMessage } from "@chipin/core/errors"
import { isSignInMethodsUnavailable } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useRouter } from "expo-router"
import { useState } from "react"
import { Alert, View } from "react-native"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AboutSection } from "@/components/settings/about-section"
import { ProfilePhotoImage } from "@/components/settings/profile-photo"
import { ReplaySection } from "@/components/settings/replay-section"
import {
  SettingsGroup,
  SettingsRow,
  SettingsRowSkeleton,
} from "@/components/settings/rows"
import { AppText } from "@/components/text"
import {
  useGetV1Blocks,
  useGetV1Me,
  useGetV1MeSignInMethods,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { offeredSignInMethodsLabel } from "@/lib/sign-in-methods"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { useSessionActions } from "@/session/provider"
import { useSession } from "@/session/use-session"
import { useTheme } from "@/theme/use-theme"

export default function SettingsScreen() {
  const router = useRouter()
  const session = useSession()
  const actions = useSessionActions()
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const methodsQuery = useGetV1MeSignInMethods({ query: { subscribed } })
  const blocksQuery = useGetV1Blocks({ query: { subscribed } })
  const blockedCount = successData(blocksQuery.data?.data)?.blocked?.length ?? 0
  const hideSignInMethods =
    methodsQuery.isError && isSignInMethodsUnavailable(methodsQuery.error)
  const me = successData(meQuery.data?.data)
  const origin = session.origin ?? ""
  const { colors } = useTheme()

  const [busyAction, setBusyAction] = useState<
    "changeServer" | "signOut" | null
  >(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const confirmChangeServer = () => {
    Alert.alert(
      "Change server?",
      "You will be signed out and this device will forget the server.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => {
            setActionError(null)
            setBusyAction("changeServer")
            void actions
              .changeServer()
              .then(() => router.replace("/connect?ownServer=1"))
              .catch((error: unknown) =>
                setActionError(
                  friendlyErrorMessage(
                    error,
                    "Could not change server. Try again."
                  )
                )
              )
              .finally(() => setBusyAction(null))
          },
          style: "destructive",
          text: "Change server",
        },
      ],
      { cancelable: true }
    )
  }

  const confirmSignOut = () => {
    Alert.alert(
      "Sign out?",
      "You can sign in again with the same server.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => {
            setActionError(null)
            setBusyAction("signOut")
            void actions
              .signOut()
              .catch((error: unknown) =>
                setActionError(
                  friendlyErrorMessage(error, "Could not sign out. Try again.")
                )
              )
              .finally(() => setBusyAction(null))
          },
          style: "destructive",
          text: "Sign out",
        },
      ],
      { cancelable: true }
    )
  }

  const refresh = usePullToRefresh([meQuery.refetch])

  return (
    <Screen refresh={refresh}>
      <ScreenHeader title="Settings" />

      {meQuery.isLoading ? (
        <SettingsGroup>
          <SettingsRowSkeleton leading />
        </SettingsGroup>
      ) : null}

      {me ? (
        <SettingsGroup>
          <SettingsRow
            accessibilityHint="Opens your profile"
            detail={me.email ?? "No email on this account"}
            label={me.name}
            leading={
              <ProfilePhotoImage
                avatarUrl={me.avatar_url}
                isPlaceholder={me.is_placeholder}
                name={me.name}
                personId={me.id}
              />
            }
            onPress={() => router.push("/settings/profile")}
          />
        </SettingsGroup>
      ) : null}

      {meQuery.error ? (
        <ErrorNotice
          message={describeError(meQuery.error)}
          onRetry={refresh.retry}
        />
      ) : null}

      {actionError ? <ErrorNotice message={actionError} /> : null}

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
          accessibilityHint="Connects an agent, approves a device or disconnects one"
          detail="Connect an agent, approve a device"
          label="Agents"
          onPress={() => router.push("/settings/agents")}
        />
        {hideSignInMethods ? null : (
          <SettingsRow
            detail={offeredSignInMethodsLabel(session.authProviders)}
            label="Sign-in methods"
            onPress={() => router.push("/settings/sign-in-methods")}
          />
        )}
        <SettingsRow
          label="Blocked people"
          right={
            <View
              style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
            >
              <AppText tone="muted" variant="small">
                {blockedCount}
              </AppText>
              <Ionicons color={colors.muted} name="chevron-forward" size={18} />
            </View>
          }
          onPress={() => router.push("/settings/blocked")}
        />
        <SettingsRow
          accessibilityHint="Chooses what this phone is told about"
          detail="What this phone is told about"
          label="Notifications"
          onPress={() => router.push("/settings/notifications")}
        />
        <SettingsRow
          accessibilityHint="Plays the introduction again"
          detail="The tour you saw on your first run"
          label="Show introduction"
          onPress={() => router.push("/onboarding?replay=1")}
        />
      </SettingsGroup>

      <SettingsGroup title="Server">
        <SettingsRow label={origin} />
        <SettingsRow
          accessibilityHint="Signs out and forgets this server"
          disabled={busyAction !== null}
          label={
            busyAction === "changeServer" ? "Changing server…" : "Change server"
          }
          loading={busyAction === "changeServer"}
          onPress={confirmChangeServer}
        />
      </SettingsGroup>

      <ReplaySection personId={me?.id ?? null} />

      <AboutSection />

      <SettingsGroup>
        <SettingsRow
          accessibilityHint="Signs out and keeps the server"
          destructive
          disabled={busyAction !== null}
          label={busyAction === "signOut" ? "Signing out…" : "Sign out"}
          loading={busyAction === "signOut"}
          onPress={confirmSignOut}
        />
      </SettingsGroup>

      <SettingsGroup title="Danger zone">
        <SettingsRow
          accessibilityHint="Deletes your account and signs out everywhere"
          detail="Deletes your account and signs out everywhere"
          label="Delete account"
          onPress={() => router.push("/settings/delete-account")}
          right={<Ionicons color={colors.owe} name="trash-outline" size={18} />}
        />
      </SettingsGroup>
    </Screen>
  )
}

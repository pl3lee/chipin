import type {
  NotificationPreferencesBody,
  UpdatePreferencesRequestBody,
} from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import Constants, { ExecutionEnvironment } from "expo-constants"
import { useFocusEffect, useRouter } from "expo-router"
import { useCallback, useState } from "react"
import {
  AppState,
  Linking,
  Platform,
  Pressable,
  Switch,
  View,
} from "react-native"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Notice } from "@/components/notice"
import { Screen } from "@/components/screen"
import { SettingsGroup, SettingsRowSkeleton } from "@/components/settings/rows"
import { SkeletonBlock } from "@/components/skeleton"
import { AppText } from "@/components/text"
import {
  getGetV1MeNotificationPreferencesQueryKey,
  useGetV1MeNotificationPreferences,
  usePatchV1MeNotificationPreferences,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import type { PushPermissionState } from "@/lib/push-permission"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import {
  askPushPermission,
  readPushPermission,
} from "@/notifications/push-devices"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

type PreferenceKey = "comments" | "expenses" | "payments"

const PREFERENCE_ROWS: readonly {
  detail: string
  key: PreferenceKey
  label: string
}[] = [
  {
    detail:
      "When an expense you're in is added, changed or deleted, or you're added to a group.",
    key: "expenses",
    label: "Expenses",
  },
  {
    detail: "When someone pays you or reminds you to settle up.",
    key: "payments",
    label: "Payments and reminders",
  },
  {
    detail: "When someone comments on an expense you're in.",
    key: "comments",
    label: "Comments",
  },
]

const SKELETON_ROWS = [0, 1, 2] as const

function PreferenceRow({
  detail,
  disabled,
  label,
  onChange,
  testID,
  value,
}: {
  detail: string
  disabled: boolean
  label: string
  onChange: (value: boolean) => void
  testID: string
  value: boolean
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessibilityLabel={`${label}, ${detail}`}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      disabled={disabled}
      onPress={() => onChange(!value)}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 12,
        minHeight: 56,
        opacity: pressed || disabled ? 0.65 : 1,
        paddingVertical: 12,
      })}
      testID={testID}
    >
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ flex: 1, gap: 2 }}
      >
        <AppText variant="body">{label}</AppText>
        <AppText tone="muted" variant="caption">
          {detail}
        </AppText>
      </View>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
      >
        <Switch
          accessible={false}
          disabled={disabled}
          ios_backgroundColor={colors.cardAlt}
          thumbColor={value ? colors.accent : colors.card}
          trackColor={{ false: colors.cardAlt, true: colors.accentSoft }}
          value={value}
        />
      </View>
    </Pressable>
  )
}

export default function NotificationsScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const subscribed = useScreenSubscribed()
  const preferencesQuery = useGetV1MeNotificationPreferences({
    query: { subscribed },
  })
  const savePreferences = usePatchV1MeNotificationPreferences({
    mutation: {
      // The draft covers this visit. Reopening must reload the saved value.
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: getGetV1MeNotificationPreferencesQueryKey(),
          refetchType: "none",
        }),
    },
  })
  const [draft, setDraft] = useState<NotificationPreferencesBody | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [permission, setPermission] = useState<PushPermissionState>("granted")

  const preferences = draft ?? successData(preferencesQuery.data?.data)

  useFocusEffect(
    useCallback(() => {
      let live = true
      const read = () => {
        void readPushPermission().then((value) => {
          if (live) {
            setPermission(value)
          }
        })
      }
      read()
      const subscription = AppState.addEventListener("change", (status) => {
        if (status === "active") {
          read()
        }
      })
      return () => {
        live = false
        subscription.remove()
      }
    }, [])
  )

  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
      return
    }
    router.replace("/(tabs)/settings")
  }

  const toggle = async (key: PreferenceKey, value: boolean) => {
    if (preferences === null) {
      return
    }
    const previous = preferences
    setMessage(null)
    setDraft({ ...previous, [key]: value })

    const patch: UpdatePreferencesRequestBody = { [key]: value }
    try {
      const response = await savePreferences.mutateAsync({ data: patch })
      setDraft(successData(response.data) ?? { ...previous, [key]: value })
    } catch (caught) {
      setDraft(previous)
      setMessage(describeError(caught))
    }
  }

  const ask = async () => {
    setPermission(await askPushPermission())
  }

  const openNotificationSettings = async () => {
    const packageName = Constants.expoConfig?.android?.package
    if (
      Platform.OS === "android" &&
      Platform.Version >= 26 &&
      Constants.executionEnvironment !== ExecutionEnvironment.StoreClient &&
      packageName
    ) {
      try {
        await Linking.sendIntent("android.settings.APP_NOTIFICATION_SETTINGS", [
          { key: "android.provider.extra.APP_PACKAGE", value: packageName },
        ])
        return
      } catch {
        // Some Android builds do not expose the notification settings activity.
      }
    }

    try {
      await Linking.openSettings()
    } catch {
      setMessage(
        Platform.OS === "android"
          ? "In phone settings, open Apps, choose ChipIn, then tap Notifications."
          : "In phone settings, choose ChipIn and allow notifications."
      )
    }
  }

  return (
    <Screen>
      <ScreenHeader onBack={goBack} title="Notifications" />

      {permission !== "granted" ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            backgroundColor: colors.warningSoft,
            borderColor: colors.warning,
            borderRadius: radii.card,
            borderWidth: 1,
            gap: 10,
            padding: 14,
          }}
        >
          <View
            style={{ alignItems: "flex-start", flexDirection: "row", gap: 10 }}
          >
            <Ionicons
              color={colors.warning}
              name="warning-outline"
              size={18}
              style={{ marginTop: 2 }}
            />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="small">
                Notifications are off for ChipIn on this phone
              </AppText>
              <AppText tone="muted" variant="caption">
                The app cannot send anything until you allow it.
              </AppText>
              {Platform.OS === "android" && permission === "denied" ? (
                <AppText tone="muted" variant="caption">
                  If App info opens, tap Notifications.
                </AppText>
              ) : null}
            </View>
          </View>
          <Button
            label={
              permission === "undetermined"
                ? "Turn on notifications"
                : "Open phone settings"
            }
            onPress={() => {
              if (permission === "undetermined") {
                void ask()
                return
              }
              void openNotificationSettings()
            }}
            variant="secondary"
          />
        </View>
      ) : null}

      {message ? <Notice message={message} tone="error" /> : null}

      {preferencesQuery.isLoading && !preferences ? (
        <SettingsGroup>
          {SKELETON_ROWS.map((row) => (
            <SettingsRowSkeleton
              key={`preference-skeleton-${row}`}
              trailing={
                <SkeletonBlock height={22} radius={radii.control} width={40} />
              }
            />
          ))}
        </SettingsGroup>
      ) : null}

      {!preferencesQuery.isLoading && preferencesQuery.error && !preferences ? (
        <ErrorNotice
          message={describeError(preferencesQuery.error)}
          onRetry={() => void preferencesQuery.refetch()}
        />
      ) : null}

      {preferences ? (
        <View style={{ gap: 8 }}>
          <SettingsGroup>
            {PREFERENCE_ROWS.map((row) => (
              <PreferenceRow
                detail={row.detail}
                disabled={savePreferences.isPending}
                key={row.key}
                label={row.label}
                onChange={(value) => void toggle(row.key, value)}
                testID={`notification-switch-${row.key}`}
                value={preferences[row.key]}
              />
            ))}
          </SettingsGroup>
          {permission !== "granted" ? (
            <AppText
              style={{ paddingHorizontal: 4 }}
              tone="muted"
              variant="small"
            >
              {savePreferences.isPending
                ? "Saving…"
                : "Saved. We will use these once notifications are on."}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </Screen>
  )
}

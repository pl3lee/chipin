import type { MeResponseBody } from "@chipin/core/generated/model"
import {
  DISCARD_PROFILE_CONFIRM,
  DISCARD_PROFILE_DESCRIPTION,
  DISCARD_PROFILE_KEEP_EDITING,
  DISCARD_PROFILE_TITLE,
} from "@chipin/core/profile-discard"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useFocusEffect, usePreventRemove } from "expo-router"
import { useCallback, useEffect, useRef, useState } from "react"
import { BackHandler, View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { ConfirmSheet } from "@/components/confirm-sheet"
import { CurrencyPicker } from "@/components/currency-picker"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { Notice } from "@/components/notice"
import { Screen } from "@/components/screen"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField, TextFieldSkeleton } from "@/components/text-field"
import { useToast } from "@/components/toast"
import { usePatchV1Me } from "@/generated/api/client"
import { describeError } from "@/lib/errors"
import {
  MAX_PROFILE_NAME_LENGTH,
  profileIsDirty,
  validateProfileName,
} from "@/lib/settings-profile"
import type { PullToRefresh } from "@/lib/use-pull-to-refresh"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { ProfilePhotoEditor, ProfilePhotoEditorSkeleton } from "./profile-photo"
import { SettingsBlock, SettingsGroup } from "./rows"

export function ProfileForm({
  me,
  onBack,
  refresh,
}: {
  me: MeResponseBody
  onBack: () => void
  refresh: PullToRefresh
}) {
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const updateMe = usePatchV1Me()
  const toast = useToast()
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const isDirty = profileIsDirty(
    { currency, name },
    { currency: me.default_currency, name: me.name }
  )

  const [discardOpen, setDiscardOpen] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [discardAction, setDiscardAction] = useState<(() => void) | null>(null)
  const pendingDiscard = useRef<(() => void) | null>(null)

  const askDiscard = useCallback((onDiscard: () => void) => {
    pendingDiscard.current = onDiscard
    setDiscardOpen(true)
  }, [])

  const disablePrevention = usePreventRemove(
    isDirty && !discarding,
    ({ repeat }) => {
      askDiscard(repeat)
    }
  )

  const requestBack = useCallback(() => {
    if (!isDirty) {
      onBack()
      return
    }
    askDiscard(() => {
      disablePrevention()
      onBack()
    })
  }, [askDiscard, disablePrevention, isDirty, onBack])

  useEffect(() => {
    if (!discarding || !discardAction) {
      return
    }
    setDiscardAction(null)
    discardAction()
  }, [discardAction, discarding])

  useFocusEffect(
    useCallback(() => {
      if (!isDirty) {
        return undefined
      }
      const subscription = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          requestBack()
          return true
        }
      )
      return () => subscription.remove()
    }, [isDirty, requestBack])
  )

  const save = async () => {
    const error = validateProfileName(name)
    setNameError(error)
    if (error) {
      return
    }

    setMessage(null)
    try {
      await updateMe.mutateAsync({
        data: { default_currency: currency, name: name.trim() },
      })
      await queryClient.invalidateQueries()
      toast.show({ check: true, message: "Profile updated." })
    } catch (caught) {
      setMessage(describeError(caught))
    }
  }

  const footer = (
    <FormFooter>
      <View style={{ gap: 8 }}>
        {isDirty ? null : (
          <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
            <Ionicons
              color={colors.owed}
              name="checkmark-circle-outline"
              size={16}
            />
            <AppText variant="small">Everything is saved.</AppText>
          </View>
        )}
        {isDirty ? (
          <Button
            disabled={updateMe.isPending}
            label={updateMe.isPending ? "Saving…" : "Save changes"}
            onPress={() => void save()}
          />
        ) : (
          <View
            accessibilityState={{ disabled: true }}
            style={{
              alignItems: "center",
              borderColor: colors.border,
              borderRadius: radii.control,
              borderWidth: 1,
              justifyContent: "center",
              minHeight: 48,
              paddingHorizontal: 18,
            }}
          >
            <AppText tone="muted" variant="heading">
              Save changes
            </AppText>
          </View>
        )}
      </View>
    </FormFooter>
  )

  return (
    <Screen footer={footer} refresh={refresh}>
      <ScreenHeader onBack={requestBack} title="Profile" />

      <SettingsGroup>
        <SettingsBlock>
          <ProfilePhotoEditor me={me} />

          <TextField
            autoCapitalize="words"
            error={nameError}
            label="Name"
            maxLength={MAX_PROFILE_NAME_LENGTH}
            onChangeText={(value) => {
              setName(value)
              setNameError(null)
              setMessage(null)
            }}
            placeholder="Ada Lovelace"
            value={name}
          />

          <CurrencyPicker
            disabled={updateMe.isPending}
            onChange={(next) => {
              setCurrency(next)
              setMessage(null)
            }}
            value={currency}
          />

          {currency !== me.default_currency ? (
            <AppText tone="muted" variant="caption">
              Not saved yet. Tap Save changes to apply.
            </AppText>
          ) : null}

          <View style={{ gap: 6 }}>
            <AppText tone="muted" variant="small">
              Email
            </AppText>
            <View
              accessibilityLabel={`Email ${me.email ?? "No email on this account"}`}
              accessible
              style={{
                alignItems: "center",
                backgroundColor: colors.cardAlt,
                borderRadius: radii.control,
                flexDirection: "row",
                gap: 8,
                minHeight: 50,
                paddingHorizontal: 14,
              }}
            >
              <Ionicons
                color={colors.muted}
                name="lock-closed-outline"
                size={16}
              />
              <AppText tone="muted" variant="body">
                {me.email ?? "No email on this account"}
              </AppText>
            </View>
          </View>
        </SettingsBlock>
      </SettingsGroup>

      {message ? <Notice message={message} tone="error" /> : null}

      <ConfirmSheet
        cancelLabel={DISCARD_PROFILE_KEEP_EDITING}
        confirmLabel={DISCARD_PROFILE_CONFIRM}
        destructive
        message={DISCARD_PROFILE_DESCRIPTION}
        onCancel={() => setDiscardOpen(false)}
        onConfirm={() => {
          const run = pendingDiscard.current
          pendingDiscard.current = null
          setDiscardOpen(false)
          if (run) {
            setDiscarding(true)
            setDiscardAction(() => run)
          }
        }}
        title={DISCARD_PROFILE_TITLE}
        visible={discardOpen}
      />
    </Screen>
  )
}

export function ProfileFormSkeleton() {
  return (
    <View style={{ gap: 20 }}>
      <SettingsGroup>
        <SettingsBlock>
          <ProfilePhotoEditorSkeleton />
          <View style={{ gap: 6 }}>
            <TextFieldSkeleton label={40} />
          </View>
          <View style={{ gap: 6 }}>
            <TextFieldSkeleton label={104} />
          </View>
          <View style={{ gap: 6 }}>
            <TextFieldSkeleton label={44} />
          </View>
        </SettingsBlock>
      </SettingsGroup>

      <SkeletonText variant="caption" width={120} />
      <ButtonSkeleton />
    </View>
  )
}

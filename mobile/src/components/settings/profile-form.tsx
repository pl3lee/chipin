import type { MeResponseBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import type { ReactNode } from "react"
import { useState } from "react"
import { View } from "react-native"
import { Button, ButtonSkeleton } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { FormFooter } from "@/components/form-footer"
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

import { SettingsBlock, SettingsGroup } from "./rows"

export function ProfileForm({
  header,
  me,
  refresh,
}: {
  header: ReactNode
  me: MeResponseBody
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
      {header}

      <SettingsGroup>
        <SettingsBlock>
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
    </Screen>
  )
}

export function ProfileFormSkeleton() {
  return (
    <View style={{ gap: 20 }}>
      <SettingsGroup>
        <SettingsBlock>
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

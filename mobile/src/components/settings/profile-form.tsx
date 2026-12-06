import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { Notice } from "@/components/notice"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { usePatchV1Me } from "@/generated/api/client"
import type { MeResponseBody } from "@/generated/api/model"
import { describeError } from "@/lib/errors"
import {
  MAX_PROFILE_NAME_LENGTH,
  profileIsDirty,
  validateProfileName,
} from "@/lib/settings-profile"
import { useStackedRows } from "@/theme/layout"
import { radii } from "@/theme/tokens"

import { SettingsBlock, SettingsGroup, SettingsGroupSkeleton } from "./rows"

export function ProfileForm({ me }: { me: MeResponseBody }) {
  const queryClient = useQueryClient()
  const stacked = useStackedRows()
  const updateMe = usePatchV1Me()
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    text: string
    tone: "error" | "success"
  } | null>(null)

  const isDirty = profileIsDirty(
    { currency, name },
    { currency: me.default_currency, name: me.name }
  )
  const status = isDirty ? null : (
    <AppText tone="muted" variant="caption">
      Everything is saved.
    </AppText>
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
      setMessage({ text: "Profile updated.", tone: "success" })
    } catch (caught) {
      setMessage({ text: describeError(caught), tone: "error" })
    }
  }

  return (
    <View style={{ gap: 20 }}>
      <SettingsGroup>
        <SettingsBlock>
          <TextField
            autoCapitalize="words"
            error={nameError}
            hint="This is the name on expenses and balances."
            label="Name"
            maxLength={MAX_PROFILE_NAME_LENGTH}
            onChangeText={(value) => {
              setName(value)
              setNameError(null)
            }}
            placeholder="Ada Lovelace"
            value={name}
          />

          <View style={{ gap: 6 }}>
            <CurrencyPicker
              disabled={updateMe.isPending}
              onChange={setCurrency}
              value={currency}
            />
            <AppText tone="muted" variant="caption">
              New groups and expenses start in this currency.
            </AppText>
          </View>
        </SettingsBlock>
      </SettingsGroup>

      <SettingsGroup title="Email">
        <SettingsBlock gap={6}>
          <AppText variant="body">
            {me.email ?? "No email on this account"}
          </AppText>
          <AppText tone="muted" variant="caption">
            Verified through Google sign-in. It cannot be changed here.
          </AppText>
        </SettingsBlock>
      </SettingsGroup>

      {message ? <Notice message={message.text} tone={message.tone} /> : null}

      <View
        style={{
          alignItems: stacked ? "stretch" : "center",
          flexDirection: stacked ? "column" : "row",
          gap: 12,
        }}
      >
        {stacked ? status : null}
        <Button
          disabled={!isDirty || updateMe.isPending}
          label={updateMe.isPending ? "Saving…" : "Save changes"}
          onPress={() => void save()}
          variant={isDirty ? "primary" : "secondary"}
        />
        {stacked ? null : status}
      </View>
    </View>
  )
}

export function ProfileFormSkeleton() {
  return (
    <View style={{ gap: 20 }}>
      <SettingsGroup>
        <SettingsBlock>
          <View style={{ gap: 6 }}>
            <SkeletonText variant="small" width={40} />
            <SkeletonBlock height={50} radius={radii.control} width="100%" />
            <SkeletonText variant="caption" width="70%" />
          </View>
          <View style={{ gap: 6 }}>
            <SkeletonText variant="small" width={104} />
            <SkeletonBlock height={50} radius={radii.control} width="100%" />
            <SkeletonText variant="caption" width="60%" />
          </View>
        </SettingsBlock>
      </SettingsGroup>

      <SettingsGroupSkeleton>
        <SettingsBlock gap={6}>
          <SkeletonText variant="body" width="55%" />
          <SkeletonText variant="caption" width="80%" />
        </SettingsBlock>
      </SettingsGroupSkeleton>

      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <SkeletonBlock height={48} radius={radii.control} width={142} />
        <SkeletonText variant="caption" width={120} />
      </View>
    </View>
  )
}

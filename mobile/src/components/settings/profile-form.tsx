import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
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

import { SettingsBlock, SettingsGroup } from "./rows"

export function ProfileForm({ me }: { me: MeResponseBody }) {
  const queryClient = useQueryClient()
  const updateMe = usePatchV1Me()
  const [name, setName] = useState(me.name)
  const [currency, setCurrency] = useState(me.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    text: string
    tone: "muted" | "owe"
  } | null>(null)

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
      setMessage({ text: "Profile updated.", tone: "muted" })
    } catch (caught) {
      setMessage({ text: describeError(caught), tone: "owe" })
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

      {message ? (
        <AppText tone={message.tone} variant="small">
          {message.text}
        </AppText>
      ) : null}

      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <Button
          disabled={!isDirty || updateMe.isPending}
          label={updateMe.isPending ? "Saving…" : "Save changes"}
          onPress={() => void save()}
          variant={isDirty ? "primary" : "secondary"}
        />
        {isDirty ? null : (
          <AppText tone="muted" variant="caption">
            Everything is saved.
          </AppText>
        )}
      </View>
    </View>
  )
}

import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { AppText, type TextTone } from "@/components/text"
import { TextField } from "@/components/text-field"
import { usePatchV1GroupsByGroupId } from "@/generated/api/client"
import type { GroupBody } from "@/generated/api/model"
import { groupErrorMessage } from "@/lib/group-error"
import { type GroupKind, isGroupKind } from "@/lib/group-kind"

import { GroupKindPicker } from "./group-kind-picker"
import { SettingsSection } from "./settings-section"

export function GroupSettingsDetails({ group }: { group: GroupBody }) {
  const queryClient = useQueryClient()
  const update = usePatchV1GroupsByGroupId()
  const [name, setName] = useState(group.name)
  const [kind, setKind] = useState<GroupKind>(
    isGroupKind(group.kind) ? group.kind : "other"
  )
  const [currency, setCurrency] = useState(group.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    text: string
    tone: TextTone
  } | null>(null)

  const isDirty =
    name.trim() !== group.name ||
    kind !== group.kind ||
    currency !== group.default_currency

  const save = async () => {
    const trimmed = name.trim()
    if (trimmed.length === 0) {
      setNameError("Give the group a name.")
      return
    }
    if (trimmed.length > 80) {
      setNameError("Keep the name under 80 characters.")
      return
    }

    setNameError(null)
    setMessage(null)
    try {
      await update.mutateAsync({
        data: { default_currency: currency, kind, name: trimmed },
        groupId: group.id,
      })
      void queryClient.invalidateQueries()
      setMessage({ text: "Group updated.", tone: "muted" })
    } catch (error) {
      setMessage({ text: groupErrorMessage(error), tone: "owe" })
    }
  }

  return (
    <SettingsSection
      description="The name, kind and default currency every new expense starts with."
      title="Group details"
    >
      <TextField
        autoCapitalize="words"
        error={nameError}
        label="Name"
        maxLength={80}
        onChangeText={(value) => {
          setName(value)
          setNameError(null)
        }}
        placeholder="Maple Street"
        value={name}
      />

      <View style={{ gap: 6 }}>
        <AppText tone="muted" variant="small">
          Kind
        </AppText>
        <GroupKindPicker
          disabled={update.isPending}
          onChange={setKind}
          value={kind}
        />
      </View>

      <CurrencyPicker
        disabled={update.isPending}
        onChange={setCurrency}
        value={currency}
      />

      {message ? (
        <AppText tone={message.tone} variant="small">
          {message.text}
        </AppText>
      ) : null}

      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <Button
          disabled={!isDirty || update.isPending}
          label={update.isPending ? "Saving…" : "Save changes"}
          onPress={() => void save()}
          variant={isDirty ? "primary" : "secondary"}
        />
        {isDirty ? null : (
          <AppText tone="muted" variant="caption">
            Everything is saved.
          </AppText>
        )}
      </View>
    </SettingsSection>
  )
}

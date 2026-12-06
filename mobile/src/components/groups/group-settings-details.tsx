import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { View } from "react-native"

import { Button } from "@/components/button"
import { CurrencyPicker } from "@/components/currency-picker"
import { Notice } from "@/components/notice"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import { usePatchV1GroupsByGroupId } from "@/generated/api/client"
import type { GroupBody } from "@/generated/api/model"
import { groupErrorMessage } from "@/lib/group-error"
import { type GroupKind, isGroupKind } from "@/lib/group-kind"
import { useStackedRows } from "@/theme/layout"
import { radii } from "@/theme/tokens"

import { GroupKindPicker } from "./group-kind-picker"
import { SettingsSection, SettingsSectionSkeleton } from "./settings-section"

export function GroupSettingsDetails({ group }: { group: GroupBody }) {
  const queryClient = useQueryClient()
  const stacked = useStackedRows()
  const update = usePatchV1GroupsByGroupId()
  const [name, setName] = useState(group.name)
  const [kind, setKind] = useState<GroupKind>(
    isGroupKind(group.kind) ? group.kind : "other"
  )
  const [currency, setCurrency] = useState(group.default_currency)
  const [nameError, setNameError] = useState<string | null>(null)
  const [message, setMessage] = useState<{
    text: string
    tone: "error" | "success"
  } | null>(null)

  const isDirty =
    name.trim() !== group.name ||
    kind !== group.kind ||
    currency !== group.default_currency
  const status = isDirty ? null : (
    <AppText tone="muted" variant="caption">
      Everything is saved.
    </AppText>
  )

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
      setMessage({ text: "Group updated.", tone: "success" })
    } catch (error) {
      setMessage({ text: groupErrorMessage(error), tone: "error" })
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
          disabled={!isDirty || update.isPending}
          label={update.isPending ? "Saving…" : "Save changes"}
          onPress={() => void save()}
          variant={isDirty ? "primary" : "secondary"}
        />
        {stacked ? null : status}
      </View>
    </SettingsSection>
  )
}

export function GroupSettingsDetailsSkeleton() {
  return (
    <SettingsSectionSkeleton>
      <View style={{ gap: 6 }}>
        <SkeletonText variant="small" width={40} />
        <SkeletonBlock height={50} radius={radii.control} width="100%" />
      </View>

      <View style={{ gap: 6 }}>
        <SkeletonText variant="small" width={32} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <SkeletonBlock height={64} radius={radii.control} width="100%" />
          </View>
          <View style={{ flex: 1 }}>
            <SkeletonBlock height={64} radius={radii.control} width="100%" />
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <SkeletonBlock height={64} radius={radii.control} width="100%" />
          </View>
          <View style={{ flex: 1 }}>
            <SkeletonBlock height={64} radius={radii.control} width="100%" />
          </View>
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <SkeletonText variant="small" width={104} />
        <SkeletonBlock height={50} radius={radii.control} width="100%" />
      </View>

      <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
        <SkeletonBlock height={48} radius={radii.control} width={142} />
        <SkeletonText variant="caption" width={120} />
      </View>
    </SettingsSectionSkeleton>
  )
}

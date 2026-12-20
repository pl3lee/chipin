import type { GroupBody } from "@chipin/core/generated/model"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { ChoiceSheet } from "./choice-sheet"

export const ALL_GROUPS = ""

export function GroupField({
  allLabel,
  disabled = false,
  groups,
  label,
  onChange,
  openSignal = 0,
  placeholder = "Choose a group",
  value,
}: {
  allLabel?: string
  disabled?: boolean
  groups: readonly GroupBody[]
  label: string
  onChange: (groupId: string) => void
  openSignal?: number
  placeholder?: string
  value: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const [seenOpenSignal, setSeenOpenSignal] = useState(0)
  if (seenOpenSignal !== openSignal) {
    setSeenOpenSignal(openSignal)
    if (openSignal > 0) {
      setOpen(true)
    }
  }
  const selected = groups.find((group) => group.id === value)
  const shown = selected
    ? selected.name
    : value === ALL_GROUPS && allLabel
      ? allLabel
      : placeholder
  const options = [
    ...(allLabel ? [{ label: allLabel, value: ALL_GROUPS }] : []),
    ...groups.map((group) => ({
      detail: group.archived_at ? "Archived" : undefined,
      label: group.name,
      value: group.id,
    })),
  ]

  return (
    <View style={{ gap: 6 }}>
      <AppText tone="muted" variant="small">
        {label}
      </AppText>
      <Pressable
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: colors.fieldBorder,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          gap: 10,
          minHeight: 50,
          opacity: pressed || disabled ? 0.65 : 1,
          paddingHorizontal: 14,
        })}
      >
        <AppText
          numberOfLines={1}
          style={{ flex: 1 }}
          tone={
            selected || (value === ALL_GROUPS && allLabel) ? "ink" : "muted"
          }
          variant="body"
        >
          {shown}
        </AppText>
        <Ionicons color={colors.muted} name="chevron-expand" size={18} />
      </Pressable>

      <ChoiceSheet
        onClose={() => setOpen(false)}
        onSelect={onChange}
        options={options}
        title={label}
        value={value}
        visible={open}
      />
    </View>
  )
}

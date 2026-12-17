import type { Person } from "@chipin/core/generated/model"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, View } from "react-native"
import { Avatar } from "@/components/avatar"
import { Sheet } from "@/components/people/sheet"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function PersonField({
  disabledId,
  label,
  meId,
  onChange,
  people,
  value,
}: {
  disabledId: string
  label: string
  meId: string
  onChange: (personId: string) => void
  people: readonly Person[]
  value: string
}) {
  const { colors } = useTheme()
  const [open, setOpen] = useState(false)
  const selected = people.find((person) => person.id === value)
  const options = people.filter((person) => person.id !== disabledId)

  return (
    <View style={{ flex: 1, gap: 6 }}>
      <AppText tone="muted" variant="small">
        {label}
      </AppText>
      <Pressable
        accessibilityLabel={`${label}: ${selected ? displayName(selected, meId) : "Choose a person"}`}
        accessibilityRole="button"
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          alignItems: "center",
          backgroundColor: colors.card,
          borderColor: colors.fieldBorder,
          borderRadius: radii.control,
          borderWidth: 1,
          flexDirection: "row",
          gap: 8,
          minHeight: 50,
          opacity: pressed ? 0.65 : 1,
          paddingHorizontal: 12,
        })}
      >
        <AppText
          numberOfLines={1}
          style={{ flex: 1 }}
          tone={selected ? "ink" : "muted"}
        >
          {selected ? displayName(selected, meId) : "Choose"}
        </AppText>
        <Ionicons color={colors.muted} name="chevron-down" size={16} />
      </Pressable>
      <Sheet onClose={() => setOpen(false)} title={label} visible={open}>
        <View>
          {options.map((person) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: person.id === value }}
              key={person.id}
              onPress={() => {
                onChange(person.id)
                setOpen(false)
              }}
              style={({ pressed }) => ({
                alignItems: "center",
                borderBottomColor: colors.border,
                borderBottomWidth: 1,
                flexDirection: "row",
                gap: 12,
                minHeight: 52,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Avatar
                id={person.id}
                isPlaceholder={person.is_placeholder}
                name={person.name}
                size={32}
              />
              <View style={{ flex: 1 }}>
                <AppText numberOfLines={1}>{displayName(person, meId)}</AppText>
              </View>
              {person.id === value ? (
                <Ionicons color={colors.accent} name="checkmark" size={18} />
              ) : null}
            </Pressable>
          ))}
        </View>
      </Sheet>
    </View>
  )
}

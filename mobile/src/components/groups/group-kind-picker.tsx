import type { LucideIcon } from "lucide-react-native"
import { Heart, House, Plane, UsersRound } from "lucide-react-native"
import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { GROUP_KINDS, type GroupKind, groupKind } from "@/lib/group-kind"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const ICONS: Record<GroupKind, LucideIcon> = {
  couple: Heart,
  home: House,
  other: UsersRound,
  trip: Plane,
}

export function GroupKindPicker({
  disabled = false,
  onChange,
  value,
}: {
  disabled?: boolean
  onChange: (next: GroupKind) => void
  value: GroupKind
}) {
  const { colors } = useTheme()

  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {GROUP_KINDS.map((entry) => {
          const selected = entry.id === value
          const Icon = ICONS[entry.id]

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled, selected }}
              disabled={disabled}
              key={entry.id}
              onPress={() => onChange(entry.id)}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: selected ? colors.accentSoft : colors.card,
                borderColor: selected ? colors.accent : colors.border,
                borderRadius: radii.control,
                borderWidth: 1,
                flexBasis: "47%",
                flexGrow: 1,
                gap: 6,
                minHeight: 64,
                justifyContent: "center",
                opacity: pressed || disabled ? 0.65 : 1,
                paddingHorizontal: 8,
                paddingVertical: 10,
              })}
            >
              <Icon
                color={selected ? colors.accent : colors.muted}
                size={20}
                strokeWidth={1.8}
              />
              <AppText tone={selected ? "accent" : "ink"} variant="small">
                {entry.label}
              </AppText>
            </Pressable>
          )
        })}
      </View>
      <AppText tone="muted" variant="caption">
        {groupKind(value).hint}
      </AppText>
    </View>
  )
}

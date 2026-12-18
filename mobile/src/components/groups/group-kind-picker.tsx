import { GROUP_KINDS, type GroupKind, groupKind } from "@chipin/core/group-kind"
import type { LucideIcon } from "lucide-react-native"
import { Heart, House, Plane, UsersRound } from "lucide-react-native"
import { Pressable, View } from "react-native"
import { SkeletonBlock, SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const GRID_GAP = 8
const TILE_HEIGHT = 64
const TILE_ICON_SIZE = 20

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
    <View style={{ gap: GRID_GAP }}>
      <View style={{ flexDirection: "row", gap: GRID_GAP }}>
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
                flex: 1,
                gap: 6,
                justifyContent: "center",
                minHeight: TILE_HEIGHT,
                opacity: pressed || disabled ? 0.65 : 1,
                paddingHorizontal: 4,
                paddingVertical: 8,
              })}
            >
              <Icon
                color={selected ? colors.accent : colors.muted}
                size={TILE_ICON_SIZE}
                strokeWidth={1.8}
              />
              <AppText
                maxFontSizeMultiplier={1.2}
                numberOfLines={1}
                tone={selected ? "accent" : "ink"}
                variant="caption"
              >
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

export function GroupKindPickerSkeleton() {
  return (
    <View style={{ gap: GRID_GAP }}>
      <View style={{ flexDirection: "row", gap: GRID_GAP }}>
        {GROUP_KINDS.map((entry) => (
          <View key={entry.id} style={{ flex: 1 }}>
            <SkeletonBlock height={TILE_HEIGHT} radius={radii.control} />
          </View>
        ))}
      </View>
      <SkeletonText variant="caption" width="70%" />
    </View>
  )
}

import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function Segmented<T extends string>({
  onChange,
  options,
  value,
}: {
  onChange: (next: T) => void
  options: readonly { id: T; label: string }[]
  value: T
}) {
  const { colors } = useTheme()

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      {options.map((option) => {
        const selected = option.id === value

        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            hitSlop={4}
            key={option.id}
            onPress={() => onChange(option.id)}
            style={({ pressed }) => ({
              backgroundColor: selected ? colors.accentSoft : colors.card,
              borderColor: selected ? colors.accent : colors.border,
              borderRadius: radii.pill,
              borderWidth: 1,
              justifyContent: "center",
              minHeight: 40,
              opacity: pressed ? 0.65 : 1,
              paddingHorizontal: 14,
            })}
          >
            <AppText
              tone={selected ? "accent" : "ink"}
              variant={selected ? "heading" : "small"}
            >
              {option.label}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export function Segmented<T extends string>({
  equal = false,
  onChange,
  options,
  value,
}: {
  /** Split one row into equal segments instead of a wrapping row of pills. */
  equal?: boolean
  onChange: (next: T) => void
  options: readonly { id: T; label: string; short?: string }[]
  value: T
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        flexDirection: "row",
        flexWrap: equal ? "nowrap" : "wrap",
        gap: equal ? 4 : 6,
      }}
    >
      {options.map((option) => {
        const selected = option.id === value

        return (
          <Pressable
            accessibilityLabel={option.label}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            hitSlop={4}
            key={option.id}
            onPress={() => onChange(option.id)}
            style={({ pressed }) => ({
              alignItems: "center",
              backgroundColor: selected ? colors.accentSoft : colors.card,
              borderColor: selected ? colors.accent : colors.border,
              borderRadius: radii.pill,
              borderWidth: 1,
              flex: equal ? 1 : undefined,
              justifyContent: "center",
              minHeight: 44,
              opacity: pressed ? 0.65 : 1,
              paddingHorizontal: equal ? 6 : 14,
            })}
          >
            <AppText
              maxFontSizeMultiplier={equal ? 1.2 : undefined}
              numberOfLines={1}
              tone={selected ? "accent" : "ink"}
              variant={selected ? "heading" : "small"}
            >
              {equal ? (option.short ?? option.label) : option.label}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

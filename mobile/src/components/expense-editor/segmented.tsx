import { Pressable, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export type SegmentedOption<T extends string> = {
  label: string
  value: T
}

export function Segmented<T extends string>({
  columns = 0,
  onChange,
  options,
  value,
}: {
  columns?: number
  onChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  value: T
}) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderColor: colors.border,
        borderRadius: radii.control,
        borderWidth: 1,
        flexDirection: "row",
        flexWrap: "wrap",
        gap: 4,
        padding: 4,
      }}
    >
      {options.map((option) => {
        const selected = option.value === value
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            key={option.value}
            onPress={() => onChange(option.value)}
            style={({ pressed }) => ({
              alignItems: "center",
              backgroundColor: selected ? colors.accentSoft : "transparent",
              borderColor: selected ? colors.accent : "transparent",
              borderRadius: radii.control - 2,
              borderWidth: 1,
              flexBasis: columns > 0 ? "31%" : "auto",
              flexGrow: 1,
              justifyContent: "center",
              minHeight: 44,
              opacity: pressed ? 0.6 : 1,
              paddingHorizontal: 8,
            })}
          >
            <AppText
              numberOfLines={1}
              tone={selected ? "accent" : "muted"}
              variant="small"
            >
              {option.label}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

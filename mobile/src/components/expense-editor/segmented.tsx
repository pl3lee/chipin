import { Pressable, ScrollView, View } from "react-native"

import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export type SegmentedOption<T extends string> = {
  label: string
  value: T
}

export function Segmented<T extends string>({
  columns,
  onChange,
  options,
  scrollable = false,
  value,
}: {
  columns?: number
  onChange: (value: T) => void
  options: readonly SegmentedOption<T>[]
  scrollable?: boolean
  value: T
}) {
  const { colors } = useTheme()
  const control = {
    backgroundColor: colors.card,
    borderColor: colors.border,
    borderRadius: radii.control,
    borderWidth: 1,
  } as const

  if (scrollable) {
    return (
      <ScrollView
        contentContainerStyle={{ gap: 4, padding: 4 }}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={control}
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
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.6 : 1,
                paddingHorizontal: 12,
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
      </ScrollView>
    )
  }

  if (columns !== undefined) {
    const rows: (typeof options)[number][][] = []
    for (let index = 0; index < options.length; index += columns) {
      rows.push(options.slice(index, index + columns))
    }
    return (
      <View style={[control, { gap: 4, padding: 4 }]}>
        {rows.map((row) => (
          <View
            key={row[0]?.value ?? "row"}
            style={{ flexDirection: "row", gap: 4 }}
          >
            {row.map((option) => {
              const selected = option.value === value
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  key={option.value}
                  onPress={() => onChange(option.value)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    backgroundColor: selected
                      ? colors.accentSoft
                      : "transparent",
                    borderColor: selected ? colors.accent : "transparent",
                    borderRadius: radii.control - 2,
                    borderWidth: 1,
                    flexBasis: 0,
                    flexGrow: 1,
                    justifyContent: "center",
                    minHeight: 44,
                    opacity: pressed ? 0.6 : 1,
                    paddingHorizontal: 4,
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
        ))}
      </View>
    )
  }

  return (
    <View style={[control, { flexDirection: "row", gap: 4, padding: 4 }]}>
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
              flexBasis: 0,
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

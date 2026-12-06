import { Pressable, View } from "react-native"

import { SkeletonBlock } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SEGMENT_HEIGHT = 44
const EQUAL_GAP = 4
const PILL_GAP = 6
const EQUAL_PADDING = 6
const PILL_PADDING = 14

const SEGMENT_SLOTS = [0, 1, 2, 3, 4, 5] as const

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
        gap: equal ? EQUAL_GAP : PILL_GAP,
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
              minHeight: SEGMENT_HEIGHT,
              opacity: pressed ? 0.65 : 1,
              paddingHorizontal: equal ? EQUAL_PADDING : PILL_PADDING,
            })}
          >
            <AppText
              maxFontSizeMultiplier={equal ? 1.2 : undefined}
              numberOfLines={1}
              tone={selected ? "accent" : "ink"}
              variant="small"
            >
              {equal ? (option.short ?? option.label) : option.label}
            </AppText>
          </Pressable>
        )
      })}
    </View>
  )
}

export function SegmentedSkeleton({ segments }: { segments: number }) {
  return (
    <View style={{ flexDirection: "row", gap: EQUAL_GAP }}>
      {SEGMENT_SLOTS.slice(0, segments).map((slot) => (
        <View key={`segment-skeleton-${slot}`} style={{ flex: 1 }}>
          <SkeletonBlock height={SEGMENT_HEIGHT} radius={radii.pill} />
        </View>
      ))}
    </View>
  )
}

import { Pressable, ScrollView, View } from "react-native"

import { SkeletonBlock } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const SEGMENT_HEIGHT = 44
const EQUAL_GAP = 4
const PILL_GAP = 6
const EQUAL_PADDING = 6
const PILL_PADDING = 14

export function Segmented<T extends string>({
  columns,
  equal = false,
  onChange,
  options,
  value,
}: {
  columns?: number
  /** Split one row into equal segments instead of a wrapping row of pills. */
  equal?: boolean
  onChange: (next: T) => void
  options: readonly { id: T; label: string }[]
  value: T
}) {
  const stretches = equal || columns !== undefined
  const { colors } = useTheme()

  const items = options.map((option) => {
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
          flex: stretches ? 1 : undefined,
          justifyContent: "center",
          minHeight: SEGMENT_HEIGHT,
          opacity: pressed ? 0.65 : 1,
          paddingHorizontal: stretches ? EQUAL_PADDING : PILL_PADDING,
        })}
      >
        <AppText
          maxFontSizeMultiplier={stretches ? 1.2 : undefined}
          numberOfLines={1}
          tone={selected ? "accent" : "ink"}
          variant="small"
        >
          {option.label}
        </AppText>
      </Pressable>
    )
  })

  if (columns !== undefined) {
    const rows: (typeof items)[number][][] = []
    for (let index = 0; index < items.length; index += columns) {
      rows.push(items.slice(index, index + columns))
    }
    return (
      <View style={{ gap: EQUAL_GAP }}>
        {rows.map((row, rowIndex) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are in a fixed order
          <View key={rowIndex} style={{ flexDirection: "row", gap: EQUAL_GAP }}>
            {row}
          </View>
        ))}
      </View>
    )
  }

  if (equal) {
    return <View style={{ flexDirection: "row", gap: EQUAL_GAP }}>{items}</View>
  }

  return (
    <ScrollView
      contentContainerStyle={{ gap: PILL_GAP }}
      horizontal
      showsHorizontalScrollIndicator={false}
    >
      {items}
    </ScrollView>
  )
}

export function SegmentedSkeleton({
  columns,
  segments,
}: {
  columns?: number
  segments: number
}) {
  const rows: number[][] = []
  const perRow = columns ?? segments
  for (let index = 0; index < segments; index += perRow) {
    rows.push(
      Array.from(
        { length: Math.min(perRow, segments - index) },
        (_, slot) => index + slot
      )
    )
  }
  return (
    <View style={{ gap: EQUAL_GAP }}>
      {rows.map((row) => (
        <View key={row[0]} style={{ flexDirection: "row", gap: EQUAL_GAP }}>
          {row.map((slot) => (
            <View key={`segment-skeleton-${slot}`} style={{ flex: 1 }}>
              <SkeletonBlock height={SEGMENT_HEIGHT} radius={radii.pill} />
            </View>
          ))}
        </View>
      ))}
    </View>
  )
}

import { Ionicons } from "@expo/vector-icons"
import { useMemo, useState } from "react"
import { Pressable, View } from "react-native"
import { Sheet } from "@/components/people/sheet"
import { AppText } from "@/components/text"
import { dateToISO, parseISODate } from "@/lib/date"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const WEEKDAYS = [
  { key: "sun", label: "S" },
  { key: "mon", label: "M" },
  { key: "tue", label: "T" },
  { key: "wed", label: "W" },
  { key: "thu", label: "T" },
  { key: "fri", label: "F" },
  { key: "sat", label: "S" },
] as const
const MONTH_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "long",
  year: "numeric",
})
const DAY_NAMES = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "long",
  weekday: "long",
  year: "numeric",
})
const CELL_WIDTH = "14.2857%"

type Cursor = { month: number; year: number }

const cursorOf = (value: string): Cursor => {
  const date = parseISODate(value) ?? new Date()
  return { month: date.getMonth(), year: date.getFullYear() }
}

type DayCell = { day: number | null; key: string }

const cellsFor = (cursor: Cursor): readonly DayCell[] => {
  const firstWeekday = new Date(cursor.year, cursor.month, 1).getDay()
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate()
  const prefix = `${cursor.year}-${cursor.month}`
  const cells: DayCell[] = []
  for (let lead = 0; lead < firstWeekday; lead += 1) {
    cells.push({ day: null, key: `${prefix}-lead-${lead}` })
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({ day, key: `${prefix}-${day}` })
  }
  let tail = 0
  while (cells.length % 7 !== 0) {
    cells.push({ day: null, key: `${prefix}-tail-${tail}` })
    tail += 1
  }
  return cells
}

export function CalendarSheet({
  onChange,
  onClose,
  title = "Pick a date",
  value,
  visible,
}: {
  onChange: (value: string) => void
  onClose: () => void
  title?: string
  value: string
  visible: boolean
}) {
  const { colors } = useTheme()
  const [cursor, setCursor] = useState<Cursor>(() => cursorOf(value))
  const [entry, setEntry] = useState({ value, visible })
  const today = dateToISO(new Date())

  if (entry.visible !== visible || entry.value !== value) {
    setEntry({ value, visible })
    if (visible) {
      setCursor(cursorOf(value))
    }
  }

  const cells = useMemo(() => cellsFor(cursor), [cursor])
  const monthLabel = MONTH_YEAR.format(new Date(cursor.year, cursor.month, 1))

  const stepMonth = (direction: -1 | 1) => {
    setCursor((current) => {
      const next = new Date(current.year, current.month + direction, 1)
      return { month: next.getMonth(), year: next.getFullYear() }
    })
  }

  const choose = (day: number) => {
    onChange(dateToISO(new Date(cursor.year, cursor.month, day)))
    onClose()
  }

  return (
    <Sheet onClose={onClose} title={title} visible={visible}>
      <View style={{ gap: 12 }}>
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <Pressable
            accessibilityLabel="Previous month"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => stepMonth(-1)}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 44,
            })}
          >
            <Ionicons color={colors.ink} name="chevron-back" size={22} />
          </Pressable>
          <AppText variant="heading">{monthLabel}</AppText>
          <Pressable
            accessibilityLabel="Next month"
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => stepMonth(1)}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 44,
            })}
          >
            <Ionicons color={colors.ink} name="chevron-forward" size={22} />
          </Pressable>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {WEEKDAYS.map((weekday) => (
            <View
              key={weekday.key}
              style={{ alignItems: "center", width: CELL_WIDTH }}
            >
              <AppText tone="muted" variant="caption">
                {weekday.label}
              </AppText>
            </View>
          ))}
          {cells.map((cell) => {
            if (cell.day === null) {
              return (
                <View
                  key={cell.key}
                  style={{ height: 44, width: CELL_WIDTH }}
                />
              )
            }
            const day = cell.day
            const iso = dateToISO(new Date(cursor.year, cursor.month, day))
            const selected = iso === value
            const isToday = iso === today
            return (
              <View
                key={cell.key}
                style={{
                  alignItems: "center",
                  height: 44,
                  justifyContent: "center",
                  width: CELL_WIDTH,
                }}
              >
                <Pressable
                  accessibilityLabel={DAY_NAMES.format(
                    new Date(cursor.year, cursor.month, day)
                  )}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  hitSlop={4}
                  onPress={() => choose(day)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    backgroundColor: selected
                      ? colors.accentSoft
                      : "transparent",
                    borderColor: selected ? colors.accent : "transparent",
                    borderRadius: radii.pill,
                    borderWidth: 1,
                    height: 40,
                    justifyContent: "center",
                    opacity: pressed ? 0.6 : 1,
                    width: 40,
                  })}
                >
                  <AppText
                    tone={selected ? "accent" : isToday ? "accent" : "ink"}
                    variant="small"
                  >
                    {day}
                  </AppText>
                </Pressable>
              </View>
            )
          })}
        </View>
      </View>
    </Sheet>
  )
}

import {
  type EditorPanel,
  SPLIT_METHOD_SENTENCE,
  type SplitMethod,
} from "@chipin/core/expense-editor"
import { Pressable, View } from "react-native"
import { AppText } from "@/components/text"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

const nameList = (names: string[]) => {
  if (names.length === 0) {
    return "nobody"
  }
  if (names.length === 1) {
    return names[0]
  }
  if (names.length === 2) {
    return `${names[0]} and ${names[1]}`
  }

  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
}

const token = { textDecorationLine: "underline" as const }

export function SentenceSummary({
  activePanel,
  onTogglePaid,
  onToggleSplit,
  payerNames,
  splitMethod,
}: {
  activePanel: EditorPanel | null
  onTogglePaid: () => void
  onToggleSplit: () => void
  payerNames: string[]
  splitMethod: SplitMethod
}) {
  const { colors } = useTheme()
  const actions = [
    {
      panel: "paid",
      label: "Paid by",
      value: nameList(payerNames),
      onPress: onTogglePaid,
    },
    {
      panel: "split",
      label: "Split",
      value: SPLIT_METHOD_SENTENCE[splitMethod],
      onPress: onToggleSplit,
    },
  ]

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {actions.map(({ panel, label, value, onPress }) => (
        <View
          key={panel}
          style={{
            alignItems: "center",
            flexDirection: "row",
            flexShrink: 1,
            gap: 4,
          }}
        >
          <AppText tone="muted" variant="body">
            {label}
          </AppText>
          <Pressable
            accessibilityHint={`Opens the ${panel === "paid" ? "payer" : "split"} panel`}
            accessibilityRole="button"
            accessibilityState={{ expanded: activePanel === panel }}
            onPress={onPress}
            style={({ pressed }) => ({
              borderColor: colors.border,
              borderRadius: radii.control,
              borderWidth: 1,
              justifyContent: "center",
              minHeight: 44,
              minWidth: 44,
              flexShrink: 1,
              opacity: pressed ? 0.6 : 1,
              paddingHorizontal: 10,
            })}
          >
            <AppText style={token} tone="accent" variant="body">
              {value}
            </AppText>
          </Pressable>
        </View>
      ))}
    </View>
  )
}

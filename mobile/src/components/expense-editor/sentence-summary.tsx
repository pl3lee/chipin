import { View } from "react-native"

import { AppText } from "@/components/text"
import {
  SPLIT_METHOD_SENTENCE,
  type SplitMethod,
} from "@/lib/expense-editor-state"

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

/** "Paid by **you**, split **equally**." One sentence, two words that open their panel. */
export function SentenceSummary({
  onTogglePaid,
  onToggleSplit,
  payerNames,
  splitMethod,
}: {
  onTogglePaid: () => void
  onToggleSplit: () => void
  payerNames: string[]
  splitMethod: SplitMethod
}) {
  return (
    <View
      style={{
        alignItems: "baseline",
        flexDirection: "row",
        flexWrap: "wrap",
      }}
    >
      <AppText tone="muted" variant="body">
        Paid by{" "}
      </AppText>
      <AppText
        accessibilityHint="Opens the payer panel"
        accessibilityRole="button"
        onPress={onTogglePaid}
        style={token}
        tone="accent"
        variant="body"
      >
        {nameList(payerNames)}
      </AppText>
      <AppText tone="muted" variant="body">
        {", split "}
      </AppText>
      <AppText
        accessibilityHint="Opens the split panel"
        accessibilityRole="button"
        onPress={onToggleSplit}
        style={token}
        tone="accent"
        variant="body"
      >
        {SPLIT_METHOD_SENTENCE[splitMethod]}
      </AppText>
      <AppText tone="muted" variant="body">
        .
      </AppText>
    </View>
  )
}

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
  const token = { textDecorationLine: "underline" as const }

  return (
    <AppText tone="muted" variant="body">
      Paid by
      <AppText
        accessibilityLabel="Change who paid"
        onPress={onTogglePaid}
        style={token}
        testID="paid-by-token"
        tone="accent"
      >
        {` ${nameList(payerNames)} `}
      </AppText>
      , split
      <AppText
        accessibilityLabel="Change how this is split"
        onPress={onToggleSplit}
        style={token}
        testID="split-token"
        tone="accent"
      >
        {` ${SPLIT_METHOD_SENTENCE[splitMethod]}`}
      </AppText>
      .
    </AppText>
  )
}

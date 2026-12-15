import { displayName } from "@chipin/core/person"
import { Pressable, View } from "react-native"
import { Money } from "@/components/money"
import { SkeletonText } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { debtInvolving, type GroupDebt } from "@/lib/group-debts"

const MAX_SENTENCES = 3
const LIST_GAP = 4

export function GroupPosition({
  debts,
  meId,
  onShowAll,
}: {
  debts: readonly GroupDebt[]
  meId: string
  onShowAll: () => void
}) {
  const mine = debtInvolving(debts, meId)

  if (mine.length === 0) {
    return (
      <AppText tone="muted" variant="small">
        You are settled up in this group.
      </AppText>
    )
  }

  const visible = mine.slice(0, MAX_SENTENCES)
  const hiddenCount = mine.length - visible.length

  return (
    <View style={{ gap: LIST_GAP }}>
      {visible.map((debt) => {
        const iOwe = debt.from.id === meId
        const counterpart = iOwe ? debt.to : debt.from

        return (
          <AppText
            key={`${debt.from.id}-${debt.to.id}-${debt.currency}`}
            variant="body"
          >
            {iOwe ? (
              <AppText tone="muted" variant="body">
                You owe{" "}
              </AppText>
            ) : null}
            <AppText style={{ fontFamily: "Geist_500Medium" }} variant="body">
              {displayName(counterpart, meId)}
            </AppText>
            {iOwe ? (
              " "
            ) : (
              <AppText tone="muted" variant="body">
                {" owes you "}
              </AppText>
            )}
            <Money
              amountMinor={debt.amountMinor}
              currency={debt.currency}
              tone={iOwe ? "owe" : "owed"}
              variant="body"
            />
          </AppText>
        )
      })}
      {hiddenCount > 0 ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={8}
          onPress={onShowAll}
          style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
        >
          <AppText tone="muted" variant="small">
            and {hiddenCount} more
          </AppText>
        </Pressable>
      ) : null}
    </View>
  )
}

export function GroupPositionSkeleton() {
  return (
    <View style={{ gap: LIST_GAP }}>
      <SkeletonText width="65%" />
      <SkeletonText width="55%" />
    </View>
  )
}

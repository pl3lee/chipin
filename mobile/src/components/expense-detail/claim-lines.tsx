import { Ionicons } from "@expo/vector-icons"
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"

import { Avatar } from "@/components/avatar"
import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { Money } from "@/components/money"
import { AppText } from "@/components/text"
import type { Expense, Item } from "@/generated/api/model"
import {
  type ClaimablePerson,
  myShareLine,
  unclaimedLinesNotice,
} from "@/lib/expense-detail"
import { formatMoney } from "@/lib/money"
import { displayName } from "@/lib/person"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { ItemsExtrasLine } from "./items-section"
import { PlainMoney } from "./plain-money"
import { DetailSection } from "./section"

const CHECK_SIZE = 22
const FACE_SIZE = 22
const FACE_OVERLAP = -7
const FACES_SHOWN = 4
const CAPTION_LINE_HEIGHT = 16

export type { ClaimablePerson }

const linePeople = (item: Item): readonly string[] => item.person_ids ?? []

const nameOf = (
  people: readonly ClaimablePerson[],
  personId: string,
  meId: string
): string =>
  displayName(
    people.find((person) => person.id === personId),
    meId,
    "Someone"
  )

/**
 * The lines of an itemized group expense as a checklist: the whole row toggles my
 * claim, a long press claims the line for someone else.
 */
export function ClaimLines({
  expense,
  meId,
  onLongPress,
  onToggle,
  people,
  pendingItemId,
}: {
  expense: Expense
  meId: string
  onLongPress: (item: Item) => void
  onToggle: (item: Item) => void
  people: readonly ClaimablePerson[]
  pendingItemId: string | null
}) {
  const notice = unclaimedLinesNotice(expense, meId)

  return (
    <DetailSection title="Items">
      <View style={{ gap: 2 }}>
        {(expense.items ?? []).map((item) => (
          <ClaimLine
            claimed={linePeople(item).includes(meId)}
            currency={expense.currency}
            item={item}
            key={item.id}
            meId={meId}
            onLongPress={() => onLongPress(item)}
            onToggle={() => onToggle(item)}
            people={people}
            pending={pendingItemId === item.id}
          />
        ))}
        <ItemsExtrasLine expense={expense} />
      </View>
      {notice ? (
        <AppText tone="muted" variant="caption">
          {notice}
        </AppText>
      ) : null}
    </DetailSection>
  )
}

function ClaimLine({
  claimed,
  currency,
  item,
  meId,
  onLongPress,
  onToggle,
  people,
  pending,
}: {
  claimed: boolean
  currency: string
  item: Item
  meId: string
  onLongPress: () => void
  onToggle: () => void
  people: readonly ClaimablePerson[]
  pending: boolean
}) {
  const { colors } = useTheme()
  const { fontScale } = useWindowDimensions()
  const slotHeight = Math.max(
    FACE_SIZE,
    Math.ceil(CAPTION_LINE_HEIGHT * fontScale)
  )
  const assignees = linePeople(item)
  const hidden = Math.max(assignees.length - FACES_SHOWN, 0)
  const spoken = [
    item.name,
    formatMoney(item.amount_minor, currency),
    assignees.length === 0
      ? "Unclaimed"
      : assignees.map((personId) => nameOf(people, personId, meId)).join(", "),
  ].join(", ")

  return (
    <Pressable
      accessibilityActions={[
        { label: "Claim for someone else", name: "claimFor" },
      ]}
      accessibilityHint={
        claimed ? "Removes you from this line" : "Claims this line for you"
      }
      accessibilityLabel={spoken}
      accessibilityRole="checkbox"
      accessibilityState={{ busy: pending, checked: claimed }}
      delayLongPress={400}
      disabled={pending}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "claimFor") {
          onLongPress()
        }
      }}
      onLongPress={onLongPress}
      onPress={onToggle}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 10,
        minHeight: 52,
        opacity: pressed || pending ? 0.6 : 1,
        paddingVertical: 6,
      })}
      testID="item-line"
    >
      <Ionicons
        color={claimed ? colors.accent : colors.muted}
        name={claimed ? "checkbox" : "square-outline"}
        size={CHECK_SIZE}
      />
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="small">{item.name}</AppText>
        {assignees.length === 0 ? (
          <View style={{ height: slotHeight, justifyContent: "center" }}>
            <AppText
              style={{ lineHeight: CAPTION_LINE_HEIGHT }}
              tone="muted"
              variant="caption"
            >
              Unclaimed
            </AppText>
          </View>
        ) : (
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              height: slotHeight,
            }}
          >
            {assignees.slice(0, FACES_SHOWN).map((personId, index) => {
              const person = people.find(
                (candidate) => candidate.id === personId
              )
              return (
                <View
                  key={personId}
                  style={{ marginLeft: index === 0 ? 0 : FACE_OVERLAP }}
                >
                  <Avatar
                    id={personId}
                    isPlaceholder={person?.isPlaceholder}
                    name={person?.name ?? "?"}
                    size={FACE_SIZE}
                  />
                </View>
              )
            })}
            {hidden > 0 ? (
              <AppText
                style={{ paddingLeft: 6 }}
                tone="muted"
                variant="caption"
              >
                {`+${hidden}`}
              </AppText>
            ) : null}
          </View>
        )}
      </View>
      <PlainMoney amountMinor={item.amount_minor} currency={currency} />
    </Pressable>
  )
}

/** The sticky footer under the checklist: what my share is until the next claim moves it. */
export function ClaimShareFooter({
  expense,
  meId,
}: {
  expense: Expense
  meId: string
}) {
  const share = myShareLine(expense, meId) ?? {
    amountMinor: 0,
    currency: expense.currency,
  }

  return (
    <AppText
      accessibilityLabel={`Your share so far ${formatMoney(share.amountMinor, share.currency)} incl. tax and tip`}
      accessibilityLiveRegion="polite"
      accessible
      style={{ paddingBottom: 10 }}
      tone="muted"
      variant="caption"
    >
      Your share so far{" "}
      <Money
        amountMinor={share.amountMinor}
        currency={share.currency}
        tone="ink"
        variant="caption"
      />{" "}
      incl. tax and tip
    </AppText>
  )
}

/**
 * The people sheet a long press opens: the group's current members, with a check on
 * the people the line is on, so a line can be claimed for a placeholder at the table.
 */
export function ClaimForSheet({
  item,
  loading,
  meId,
  onClose,
  onSetClaim,
  people,
  pendingItemId,
}: {
  item: Item | null
  loading: boolean
  meId: string
  onClose: () => void
  onSetClaim: (personId: string, claimed: boolean) => void
  people: readonly ClaimablePerson[]
  pendingItemId: string | null
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const claimed = new Set(item ? linePeople(item) : [])

  return (
    <BottomSheetModal onClose={onClose} visible={item !== null}>
      <SafeAreaView
        edges={["bottom", "left", "right"]}
        style={{
          alignSelf: "center",
          backgroundColor: colors.page,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          maxHeight: height * 0.7,
          maxWidth: 560,
          width: "100%",
        }}
      >
        <View style={{ gap: 12, padding: 20 }}>
          <View
            style={{
              alignItems: "center",
              flexDirection: "row",
              gap: 8,
              justifyContent: "space-between",
            }}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="title">Claim for…</AppText>
              {item ? (
                <AppText tone="muted" variant="small">
                  {item.name}
                </AppText>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={onClose}
              style={({ pressed }) => ({
                justifyContent: "center",
                minHeight: 44,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <AppText tone="accent" variant="heading">
                Done
              </AppText>
            </Pressable>
          </View>

          <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            <View
              style={{
                backgroundColor: colors.border,
                borderRadius: radii.card,
                gap: 1,
                overflow: "hidden",
              }}
            >
              {people.map((person) => {
                const on = claimed.has(person.id)
                const name = displayName(person, meId, "Unknown")

                return (
                  <Pressable
                    accessibilityLabel={`Claim for ${name}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    disabled={pendingItemId !== null}
                    key={person.id}
                    onPress={() => onSetClaim(person.id, !on)}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      backgroundColor: colors.card,
                      flexDirection: "row",
                      gap: 10,
                      minHeight: 52,
                      opacity: pressed ? 0.6 : 1,
                      paddingHorizontal: 14,
                      paddingVertical: 8,
                    })}
                    testID="claim-for-row"
                  >
                    <Avatar
                      id={person.id}
                      isPlaceholder={person.isPlaceholder}
                      name={person.name}
                      size={28}
                    />
                    <AppText
                      numberOfLines={1}
                      style={{ flex: 1 }}
                      variant="body"
                    >
                      {name}
                    </AppText>
                    <Ionicons
                      color={on ? colors.accent : colors.muted}
                      name={on ? "checkbox" : "square-outline"}
                      size={CHECK_SIZE}
                    />
                  </Pressable>
                )
              })}
            </View>
            {loading ? (
              <AppText
                style={{ paddingTop: 10 }}
                tone="muted"
                variant="caption"
              >
                Loading the group's people…
              </AppText>
            ) : null}
          </ScrollView>
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  )
}

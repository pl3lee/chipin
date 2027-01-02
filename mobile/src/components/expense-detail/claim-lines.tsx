import type { Expense, Item } from "@chipin/core/generated/model"
import {
  CLAIM_HINT,
  CLAIMS_DECLINED_NOTE,
  claimPrompt,
  isSavingLine,
} from "@chipin/core/item-claims"
import { formatMoney } from "@chipin/core/money"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useState } from "react"
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import {
  BottomSheetModal,
  useSheetAction,
} from "@/components/bottom-sheet-modal"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { Money } from "@/components/money"
import { SheetHeader } from "@/components/sheet-header"
import { AppText } from "@/components/text"
import {
  type ClaimablePerson,
  myShareLine,
  unclaimedLinesNotice,
} from "@/lib/expense-detail"
import type { ItemClaims } from "@/lib/use-item-claims"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { ItemsExtrasLine } from "./items-section"
import { PlainMoney } from "./plain-money"
import { DetailSection } from "./section"

const CHECK_SIZE = 22
const FACE_SIZE = 22
const FACE_OVERLAP = -8
const FACES_SHOWN = 2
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
  claims,
  expense,
  hideError,
  meId,
  onClaimFor,
  people,
}: {
  claims: ItemClaims
  expense: Expense
  hideError: boolean
  meId: string
  onClaimFor: (item: Item) => void
  people: readonly ClaimablePerson[]
}) {
  const notice = unclaimedLinesNotice(expense, meId)
  const prompt = claimPrompt(expense, meId)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerSession, setPickerSession] = useState(0)

  const openPicker = () => {
    setPickerSession((session) => session + 1)
    setPickerOpen(true)
  }

  return (
    <>
      <DetailSection title="Items">
        <AppText tone="muted" variant="caption">
          {CLAIM_HINT}
        </AppText>
        <View style={{ gap: 2 }}>
          {(expense.items ?? []).map((item) => {
            const claimed = linePeople(item).includes(meId)
            return (
              <ClaimLine
                claimed={claimed}
                currency={expense.currency}
                item={item}
                key={item.id}
                meId={meId}
                onLongPress={() => onClaimFor(item)}
                onToggle={() =>
                  void claims.change(item, { claim: !claimed, personId: meId })
                }
                people={people}
                pending={
                  claims.declining || isSavingLine(claims.saves, item.id)
                }
              />
            )
          })}
          <ItemsExtrasLine expense={expense} />
        </View>
        {notice ? (
          <AppText tone="muted" variant="caption">
            {notice}
          </AppText>
        ) : null}
        {prompt === "declined" ? (
          <AppText tone="muted" variant="caption">
            {CLAIMS_DECLINED_NOTE}
          </AppText>
        ) : null}
        <View style={{ gap: 4 }}>
          <Button
            disabled={claims.declining}
            label="Claim for someone else"
            onPress={openPicker}
            variant="secondary"
          />
          {prompt !== null && prompt !== "declined" ? (
            <Button
              disabled={claims.declining || claims.saves.pending.length > 0}
              label={prompt.action}
              onPress={() => void claims.declineRest()}
              variant="ghost"
            />
          ) : null}
        </View>
        {claims.errors && !hideError ? (
          <ErrorNotice message={claims.errors} />
        ) : null}
      </DetailSection>
      <ClaimLinePickerSheet
        expense={expense}
        key={`picker-${pickerSession}`}
        onClose={() => setPickerOpen(false)}
        onPick={onClaimFor}
        visible={pickerOpen}
      />
    </>
  )
}

function ClaimLinePickerSheet({
  expense,
  onClose,
  onPick,
  visible,
}: {
  expense: Expense
  onClose: () => void
  onPick: (item: Item) => void
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()

  return (
    <BottomSheetModal onClose={onClose} visible={visible}>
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
        <SheetHeader onClose={onClose} title="Claim for someone else" />
        <View
          style={{
            gap: 8,
            paddingBottom: 20,
            paddingHorizontal: 20,
            paddingTop: 4,
          }}
        >
          <AppText tone="muted" variant="small">
            Choose a line.
          </AppText>
          <ScrollView style={{ flexShrink: 1 }}>
            {(expense.items ?? []).map((item) => (
              <ClaimPickerRow
                currency={expense.currency}
                item={item}
                key={item.id}
                onPick={onPick}
              />
            ))}
          </ScrollView>
        </View>
      </SafeAreaView>
    </BottomSheetModal>
  )
}

function ClaimPickerRow({
  currency,
  item,
  onPick,
}: {
  currency: string
  item: Item
  onPick: (item: Item) => void
}) {
  const runInSheet = useSheetAction()

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => runInSheet(() => onPick(item))}
      style={({ pressed }) => ({
        alignItems: "center",
        flexDirection: "row",
        gap: 10,
        justifyContent: "space-between",
        minHeight: 52,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <AppText variant="small">{item.name}</AppText>
      <PlainMoney amountMinor={item.amount_minor} currency={currency} />
    </Pressable>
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
      accessibilityState={{
        busy: pending,
        checked: claimed,
        disabled: pending,
      }}
      delayLongPress={400}
      disabled={pending}
      onAccessibilityAction={(event) => {
        if (!pending && event.nativeEvent.actionName === "claimFor") {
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
                  style={{
                    borderColor: colors.page,
                    borderRadius: FACE_SIZE / 2,
                    borderWidth: 2,
                    marginLeft: index === 0 ? 0 : FACE_OVERLAP,
                  }}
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
  saved,
}: {
  expense: Expense
  meId: string
  saved: boolean
}) {
  const share = myShareLine(expense, meId) ?? {
    amountMinor: 0,
    currency: expense.currency,
  }

  return (
    <View
      style={{
        alignItems: "baseline",
        flexDirection: "row",
        gap: 12,
        justifyContent: "space-between",
        paddingBottom: 10,
      }}
    >
      <AppText
        accessibilityLabel={`Your share so far ${formatMoney(share.amountMinor, share.currency)} incl. tax and tip`}
        accessibilityLiveRegion="polite"
        accessible
        style={{ flexShrink: 1 }}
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
      {saved ? (
        <AppText tone="muted" variant="caption">
          Saved
        </AppText>
      ) : null}
    </View>
  )
}

/**
 * The people sheet a long press opens: the group's current members, with a check on
 * the people the line is on, so a line can be claimed for a placeholder at the table.
 */
export function ClaimForSheet({
  error,
  item,
  loading,
  meId,
  onClose,
  onSetClaim,
  onSplitAmongEveryone,
  people,
  pending,
}: {
  error?: string
  item: Item | null
  loading: boolean
  meId: string
  onClose: () => void
  onSetClaim: (personId: string, claimed: boolean) => void
  onSplitAmongEveryone: () => void
  people: readonly ClaimablePerson[]
  pending: boolean
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const claimed = new Set(item ? linePeople(item) : [])
  const everyoneClaimed = !people.some((person) => !claimed.has(person.id))
  const everyoneDimmed = loading || everyoneClaimed
  const everyoneDisabled = everyoneDimmed || pending
  const claimForRow = {
    alignItems: "center",
    backgroundColor: colors.card,
    flexDirection: "row",
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 8,
  } as const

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
        <SheetHeader onClose={onClose} title="Claim for…" />
        <View
          style={{
            gap: 12,
            paddingBottom: 20,
            paddingHorizontal: 20,
            paddingTop: 4,
          }}
        >
          {item ? (
            <AppText tone="muted" variant="small">
              {item.name}
            </AppText>
          ) : null}

          <ScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            <View
              style={{
                backgroundColor: colors.border,
                borderRadius: radii.card,
                gap: 1,
                overflow: "hidden",
              }}
            >
              <Pressable
                accessibilityHint={
                  item ? `Splits ${item.name} among everyone` : undefined
                }
                accessibilityRole="button"
                accessibilityState={{
                  busy: pending,
                  disabled: everyoneDisabled,
                }}
                disabled={everyoneDisabled}
                onPress={onSplitAmongEveryone}
                style={({ pressed }) => ({
                  ...claimForRow,
                  opacity: everyoneDimmed || pressed ? 0.6 : 1,
                })}
              >
                <View
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{
                    alignItems: "center",
                    backgroundColor: colors.cardAlt,
                    borderRadius: 14,
                    height: 28,
                    justifyContent: "center",
                    width: 28,
                  }}
                >
                  <Ionicons
                    color={colors.muted}
                    name="people-outline"
                    size={17}
                  />
                </View>
                <AppText variant="body">Everyone</AppText>
              </Pressable>
              {people.map((person) => {
                const on = claimed.has(person.id)
                const name = displayName(person, meId, "Unknown")

                return (
                  <Pressable
                    accessibilityLabel={`${item?.name ?? "Item"}, claim for ${name}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{
                      busy: pending,
                      checked: on,
                      disabled: pending,
                    }}
                    disabled={pending}
                    key={person.id}
                    onPress={() => onSetClaim(person.id, !on)}
                    style={({ pressed }) => ({
                      ...claimForRow,
                      opacity: pressed ? 0.6 : 1,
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
            {error ? <ErrorNotice message={error} /> : null}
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

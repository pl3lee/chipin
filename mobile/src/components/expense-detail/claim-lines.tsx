import { type ClaimChange, myClaimChanges } from "@chipin/core/claim-changes"
import type { Expense, Item } from "@chipin/core/generated/model"
import { formatMoney } from "@chipin/core/money"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useEffect, useRef, useState } from "react"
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
  claimBusy,
  confirming,
  error,
  expense,
  meId,
  onConfirm,
  onLongPress,
  onSaveMyClaims,
  onToggle,
  people,
  savingMine,
}: {
  claimBusy: boolean
  confirming: boolean
  error: { message: string; scope: "confirm" | "for" | "line" | "mine" } | null
  expense: Expense
  meId: string
  onConfirm: () => void
  onLongPress: (item: Item) => void
  onSaveMyClaims: (changes: readonly ClaimChange<Item>[]) => Promise<boolean>
  onToggle: (item: Item) => void
  people: readonly ClaimablePerson[]
  savingMine: boolean
}) {
  const notice = unclaimedLinesNotice(expense, meId)
  const busy = claimBusy
  const [pickerOpen, setPickerOpen] = useState(false)
  const [mineOpen, setMineOpen] = useState(false)
  const [pickerSession, setPickerSession] = useState(0)
  const [mineSession, setMineSession] = useState(0)

  const openPicker = () => {
    setPickerSession((session) => session + 1)
    setPickerOpen(true)
  }

  const openMine = () => {
    setMineSession((session) => session + 1)
    setMineOpen(true)
  }

  return (
    <>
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
              pending={busy}
            />
          ))}
          <ItemsExtrasLine expense={expense} />
        </View>
        <View style={{ gap: 10 }}>
          <Button disabled={busy} label="Claim my items" onPress={openMine} />
          <Button
            disabled={busy}
            label="Claim for someone else"
            onPress={openPicker}
            variant="secondary"
          />
        </View>
        {notice ? (
          <AppText tone="muted" variant="caption">
            {notice}
          </AppText>
        ) : null}
        {expense.let_people_claim_items && expense.deleted_at === null ? (
          expense.needs_item_claim_confirmation || confirming ? (
            <View style={{ gap: 8 }}>
              <AppText tone="muted" variant="caption">
                Confirm your item choices. You can still change them afterward.
              </AppText>
              <Button
                disabled={busy}
                label={confirming ? "Confirming…" : "Done claiming"}
                onPress={onConfirm}
              />
            </View>
          ) : (
            <AppText tone="muted" variant="caption">
              Claims confirmed
            </AppText>
          )
        ) : null}
        {error && !(error.scope === "mine" && mineOpen) ? (
          <ErrorNotice message={error.message} />
        ) : null}
      </DetailSection>
      <ClaimLinePickerSheet
        expense={expense}
        key={`picker-${pickerSession}`}
        onClose={() => setPickerOpen(false)}
        onPick={onLongPress}
        visible={pickerOpen}
      />
      <ClaimMineSheet
        error={error?.scope === "mine" ? error.message : undefined}
        expense={expense}
        key={`mine-${mineSession}`}
        meId={meId}
        onClose={() => {
          if (!savingMine) {
            setMineOpen(false)
          }
        }}
        onSave={onSaveMyClaims}
        onSaved={() => setMineOpen(false)}
        saving={savingMine}
        visible={mineOpen}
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

function ClaimMineSheet({
  error,
  expense,
  meId,
  onClose,
  onSave,
  onSaved,
  saving,
  visible,
}: {
  error?: string
  expense: Expense
  meId: string
  onClose: () => void
  onSave: (changes: readonly ClaimChange<Item>[]) => Promise<boolean>
  onSaved: () => void
  saving: boolean
  visible: boolean
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const [selected, setSelected] = useState<readonly string[]>([])
  const [toggled, setToggled] = useState<readonly string[]>([])
  const wasVisible = useRef(false)

  useEffect(() => {
    if (visible && !wasVisible.current) {
      setSelected(
        (expense.items ?? [])
          .filter((item) => linePeople(item).includes(meId))
          .map((item) => item.id)
      )
      setToggled([])
    }
    wasVisible.current = visible
  }, [expense.items, meId, visible])

  const toggle = (item: Item) => {
    setSelected((current) =>
      current.includes(item.id)
        ? current.filter((id) => id !== item.id)
        : [...current, item.id]
    )
    setToggled((current) =>
      current.includes(item.id) ? current : [...current, item.id]
    )
  }

  const save = async () => {
    const changes = myClaimChanges(expense.items ?? [], selected, toggled, meId)
    if (await onSave(changes)) {
      onSaved()
    }
  }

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
        <SheetHeader onClose={onClose} title="Claim my items" />
        <View
          style={{
            gap: 12,
            paddingBottom: 20,
            paddingHorizontal: 20,
            paddingTop: 4,
          }}
        >
          <AppText tone="muted" variant="small">
            Tick the lines you had, then save your claims.
          </AppText>
          <ScrollView style={{ flexShrink: 1 }}>
            {(expense.items ?? []).map((item) => {
              const ticked = selected.includes(item.id)
              return (
                <Pressable
                  accessibilityLabel={`${item.name}, ${formatMoney(item.amount_minor, expense.currency)}, ${ticked ? "Claimed by you" : "Unclaimed by you"}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: ticked, disabled: saving }}
                  disabled={saving}
                  key={item.id}
                  onPress={() => toggle(item)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 10,
                    minHeight: 52,
                    opacity: pressed || saving ? 0.6 : 1,
                  })}
                >
                  <Ionicons
                    color={ticked ? colors.accent : colors.muted}
                    name={ticked ? "checkbox" : "square-outline"}
                    size={CHECK_SIZE}
                  />
                  <AppText style={{ flex: 1 }} variant="small">
                    {item.name}
                  </AppText>
                  <PlainMoney
                    amountMinor={item.amount_minor}
                    currency={expense.currency}
                  />
                </Pressable>
              )
            })}
          </ScrollView>
          {error ? <ErrorNotice message={error} /> : null}
          <Button
            disabled={saving}
            label={saving ? "Saving claims…" : "Save my claims"}
            onPress={() => void save()}
          />
        </View>
      </SafeAreaView>
    </BottomSheetModal>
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
  error,
  item,
  loading,
  meId,
  onClose,
  onSetClaim,
  onSplitAmongEveryone,
  people,
  pendingItemId,
}: {
  error?: string
  item: Item | null
  loading: boolean
  meId: string
  onClose: () => void
  onSetClaim: (personId: string, claimed: boolean) => void
  onSplitAmongEveryone: () => void
  people: readonly ClaimablePerson[]
  pendingItemId: string | null
}) {
  const { colors } = useTheme()
  const { height } = useWindowDimensions()
  const claimed = new Set(item ? linePeople(item) : [])
  const pending = pendingItemId !== null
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

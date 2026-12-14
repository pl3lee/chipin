import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import type { Expense, SuggestionBody } from "@chipin/core/generated/model"
import {
  currencySymbol,
  DEFAULT_CURRENCY,
  formatMoney,
  fromMinor,
} from "@chipin/core/money"
import {
  draftKey,
  isDraftDirty,
  type PaymentDraft,
  paymentCurrency,
  paymentForm,
  paymentPeople,
  pickedPerson,
  recordedForPayment,
  suggestionLine,
  suggestionsForPerson,
  swappedSides,
  validatePaymentDraft,
} from "@chipin/core/payment-draft"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useQueryClient } from "@tanstack/react-query"
import { usePreventRemove } from "expo-router"
import type { ReactNode } from "react"
import { useMemo, useRef, useState } from "react"
import type { ViewStyle } from "react-native"
import { Alert, Keyboard, Platform, Pressable, View } from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import { BUTTON_HEIGHT, Button, ButtonSkeleton } from "@/components/button"
import { Chip } from "@/components/chip"
import {
  CurrencyPicker,
  CurrencyPickerSkeleton,
} from "@/components/currency-picker"
import { Divider } from "@/components/divider"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Money } from "@/components/money"
import { contentColumn, Screen } from "@/components/screen"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField, TextFieldSkeleton } from "@/components/text-field"
import { useToast } from "@/components/toast"
import {
  useGetV1ExpensesByExpenseId,
  useGetV1Friends,
  useGetV1Groups,
  useGetV1Me,
  useGetV1SettleUp,
  usePostV1Payments,
  usePutV1PaymentsByExpenseId,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { dateToISO, formatLongDate, parseISODate } from "@/lib/date"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { reportTelemetry } from "@/telemetry/report"
import { useStackedRows } from "@/theme/layout"
import type { ThemeColors } from "@/theme/tokens"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { PersonField } from "./person-field"

const SUGGESTION_ROW: ViewStyle = {
  alignItems: "center",
  flexDirection: "row",
  gap: 10,
  paddingVertical: 12,
}
const SUGGESTION_AVATAR_SIZE = 28
const SUGGESTION_TEXT_GAP = 2
const SUGGESTION_CHEVRON_SIZE = 16
const FORM_GAP = 14
const CHIP_HEIGHT = 44
const CHIP_WIDTHS = [68, 96] as const

const CURRENCY_WIDTH = 76
const CANCEL_WIDTH = 96
const FORM_BOTTOM_GAP = 24
const FOOTER_PADDING = 12
const SKELETON_FORM_BOTTOM = FORM_BOTTOM_GAP + BUTTON_HEIGHT + FOOTER_PADDING

const peopleRowFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "stretch" : "flex-end",
  flexDirection: stacked ? "column" : "row",
  gap: 8,
})

const FOOTER_ACTIONS: ViewStyle = {
  flexDirection: "row",
  gap: 10,
  paddingHorizontal: 20,
}

const footerFrame = (
  colors: ThemeColors,
  safeBottom: number,
  keyboardHeight: number
): ViewStyle => ({
  backgroundColor: colors.page,
  borderTopColor: colors.border,
  borderTopWidth: 1,
  bottom: keyboardHeight,
  left: 0,
  paddingBottom: keyboardHeight > 0 ? FOOTER_PADDING : safeBottom,
  paddingTop: FOOTER_PADDING,
  position: "absolute",
  right: 0,
})

const suggestionParams = (groupId: string | null) =>
  groupId === null ? undefined : { group_id: groupId }

function PaymentWarning({ children }: { children: ReactNode }) {
  const { colors } = useTheme()

  return (
    <View
      style={{
        backgroundColor: colors.warningSoft,
        borderRadius: radii.control,
        flexDirection: "row",
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
      }}
    >
      <Ionicons color={colors.warning} name="warning-outline" size={18} />
      <AppText style={{ flex: 1 }} variant="small">
        {children}
      </AppText>
    </View>
  )
}

function SuggestionRowsSkeleton() {
  return (
    <View>
      {[0, 1].map((line) => (
        <View key={`suggestion-skeleton-${line}`}>
          {line > 0 ? <Divider /> : null}
          <View style={SUGGESTION_ROW}>
            <SkeletonCircle size={SUGGESTION_AVATAR_SIZE} />
            <View style={{ flex: 1, gap: SUGGESTION_TEXT_GAP }}>
              <SkeletonText variant="small" width="75%" />
              <SkeletonText variant="caption" width="35%" />
            </View>
            <SkeletonBlock
              height={SUGGESTION_CHEVRON_SIZE}
              radius={8}
              width={SUGGESTION_CHEVRON_SIZE}
            />
          </View>
        </View>
      ))}
    </View>
  )
}

function SettleUpFormSkeleton() {
  return (
    <View style={{ gap: FORM_GAP }}>
      <SkeletonBlock height={52} radius={radii.control} />

      <View style={{ alignItems: "flex-end", flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <TextFieldSkeleton label={58} mono />
        </View>
        <View style={{ width: CURRENCY_WIDTH }}>
          <CurrencyPickerSkeleton compact />
        </View>
      </View>

      <View style={{ gap: 6 }}>
        <TextFieldSkeleton label={30} />
        <View style={{ flexDirection: "row", gap: 8 }}>
          {CHIP_WIDTHS.map((width) => (
            <SkeletonBlock
              height={CHIP_HEIGHT}
              key={`chip-skeleton-${width}`}
              radius={radii.pill}
              width={width}
            />
          ))}
        </View>
      </View>

      <TextFieldSkeleton label={92} />
    </View>
  )
}

function SettleUpFooterSkeleton() {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()

  return (
    <View style={footerFrame(colors, insets.bottom, keyboardHeight)}>
      <View style={[contentColumn, FOOTER_ACTIONS]}>
        <ButtonSkeleton width={CANCEL_WIDTH} />
        <View style={{ flex: 1 }}>
          <ButtonSkeleton />
        </View>
      </View>
    </View>
  )
}

export function SettleUpView({
  groupId,
  onClose,
  paymentId,
  personId,
}: {
  groupId: string | null
  onClose: () => void
  paymentId: string | null
  personId: string | null
}) {
  const subscribed = useScreenSubscribed()
  const insets = useSafeAreaInsets()
  const paymentQuery = useGetV1ExpensesByExpenseId(paymentId ?? "", {
    query: { enabled: paymentId !== null, subscribed },
  })
  const refresh = usePullToRefresh([paymentQuery.refetch])
  const payment =
    paymentId === null ? null : successData(paymentQuery.data?.data)

  if (paymentId === null) {
    return (
      <SettleUpForm
        groupId={groupId}
        onClose={onClose}
        payment={null}
        personId={personId}
      />
    )
  }

  if (payment) {
    return (
      <SettleUpForm
        key={payment.id}
        groupId={groupId}
        onClose={onClose}
        payment={payment}
        personId={personId}
      />
    )
  }

  return (
    <View style={{ flex: 1 }}>
      <Screen
        contentStyle={
          paymentQuery.isLoading
            ? { paddingBottom: SKELETON_FORM_BOTTOM + insets.bottom }
            : undefined
        }
        refresh={refresh}
      >
        <ScreenHeader onBack={onClose} title="Edit payment" />
        {paymentQuery.isLoading ? <SettleUpFormSkeleton /> : null}
        {!paymentQuery.isLoading && paymentQuery.error ? (
          <ErrorNotice
            message={describeError(paymentQuery.error)}
            onRetry={refresh.retry}
          />
        ) : null}
        {!paymentQuery.isLoading && !paymentQuery.error ? (
          <AppText tone="muted" variant="small">
            This payment is not available.
          </AppText>
        ) : null}
      </Screen>
      {paymentQuery.isLoading ? <SettleUpFooterSkeleton /> : null}
    </View>
  )
}

function SettleUpForm({
  groupId,
  onClose,
  payment,
  personId,
}: {
  groupId: string | null
  onClose: () => void
  payment: Expense | null
  personId: string | null
}) {
  const queryClient = useQueryClient()
  const { colors, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const stacked = useStackedRows()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)
  const payer = payment?.payers?.[0]?.person
  const receiver = payment?.shares?.[0]?.person
  const subscribed = useScreenSubscribed()
  const meQuery = useGetV1Me({ query: { subscribed } })
  const friendsQuery = useGetV1Friends({ query: { subscribed } })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { subscribed } }
  )
  const suggestionsQuery = useGetV1SettleUp(suggestionParams(groupId), {
    query: { enabled: payment === null, subscribed },
  })
  const createPayment = usePostV1Payments()
  const updatePayment = usePutV1PaymentsByExpenseId()

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const suggestions =
    successData(suggestionsQuery.data?.data)?.suggestions ?? []
  const visibleSuggestions = suggestionsForPerson(suggestions, personId)

  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState<SuggestionBody | null>(null)
  const [initial] = useState<{
    draft: PaymentDraft
    groupId: string | null
  }>(() => ({
    draft: {
      amount: payment ? fromMinor(payment.total_minor, payment.currency) : "",
      currency: payment?.currency ?? DEFAULT_CURRENCY,
      date: payment?.date ?? todayISO(),
      fromId: payer?.id ?? "",
      notes: payment?.notes ?? "",
      toId: receiver?.id ?? "",
    },
    groupId: payment?.group_id ?? groupId,
  }))
  const [fromId, setFromId] = useState(initial.draft.fromId)
  const [toId, setToId] = useState(initial.draft.toId)
  const [amount, setAmount] = useState(initial.draft.amount)
  const [currency, setCurrency] = useState(initial.draft.currency)
  const [date, setDate] = useState(initial.draft.date)
  const [notes, setNotes] = useState(initial.draft.notes)
  const [paymentGroupId, setPaymentGroupId] = useState<string | null>(
    initial.groupId
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [snapshot, setSnapshot] = useState<string | null>(() =>
    payment ? draftKey(initial.draft, initial.groupId) : null
  )
  const toast = useToast()
  const [directionPicked, setDirectionPicked] = useState(false)
  const [thirdParty, setThirdParty] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [footerHeight, setFooterHeight] = useState(0)
  const formRevealed = useRef(false)
  const settleUpStartReported = useRef(false)
  const savingRef = useRef(false)
  const reportSettleUpStart = () => {
    if (payment !== null || settleUpStartReported.current) {
      return
    }
    settleUpStartReported.current = true
    void reportTelemetry("settle_up_started")
  }

  const contextGroup = groups.find((group) => group.id === paymentGroupId)
  const people = useMemo(
    () =>
      paymentPeople({
        me,
        payment,
        people: contextGroup ? (contextGroup.members ?? []) : friends,
      }),
    [contextGroup, friends, me, payment]
  )
  const amountResult = evaluateAmountExpression(amount, currency)
  const draft: PaymentDraft = {
    amount,
    currency,
    date,
    fromId,
    notes,
    toId,
  }
  const form = paymentForm({
    draft,
    editing: payment !== null,
    groupId: paymentGroupId,
    manual,
    meId,
    people,
    selected,
    suggestions,
    today: todayISO(),
  })
  const {
    balance: balanceDebt,
    balanceLine,
    editingForeign,
    formVisible,
    iPaid,
    meInvolved,
    otherId,
    otherName,
    otherPerson,
    warnings,
  } = form
  const setupReady =
    meId !== "" &&
    suggestionsQuery.isSuccess &&
    (groupId === null || groupsQuery.isSuccess)

  const setOtherId = (personId: string) => {
    const sides = pickedPerson({
      directionPicked,
      draft,
      groupId: paymentGroupId,
      meId,
      personId,
      suggestions,
    })
    setFromId(sides.fromId)
    setToId(sides.toId)
  }

  const toggleThirdParty = () => {
    if (!thirdParty) {
      setThirdParty(true)
      return
    }
    setThirdParty(false)
    setDirectionPicked(false)
    setOtherId(otherId)
  }

  const setDirection = (nextIpaid: boolean) => {
    if (!meInvolved || nextIpaid === iPaid) {
      return
    }
    setDirectionPicked(true)
    const sides = swappedSides(draft)
    setFromId(sides.fromId)
    setToId(sides.toId)
  }

  const dirty = isDraftDirty(snapshot, draft, paymentGroupId)

  const askDiscard = (onDiscard: () => void) => {
    Alert.alert("Discard this payment?", undefined, [
      { style: "cancel", text: "Keep editing" },
      {
        onPress: () => {
          setSnapshot(draftKey(draft, paymentGroupId))
          onDiscard()
        },
        style: "destructive",
        text: "Discard",
      },
    ])
  }

  // A save in flight owns the screen: Back, the swipe and the chevron stay
  // blocked without a prompt until the write lands or fails.
  const disablePrevention = usePreventRemove(dirty || saving, ({ repeat }) => {
    if (saving) {
      return
    }
    askDiscard(repeat)
  })

  const attemptClose = () => {
    if (saving) {
      return
    }
    if (dirty) {
      askDiscard(() => {
        disablePrevention()
        onClose()
      })
      return
    }
    onClose()
  }

  const runOrAsk = (action: () => void) => {
    if (saving) {
      return
    }
    if (dirty) {
      askDiscard(action)
      return
    }
    action()
  }

  const check = validatePaymentDraft(draft, paymentGroupId, meId || undefined)
  const canSubmit = formVisible && check.ok

  const loadError =
    suggestionsQuery.error ??
    meQuery.error ??
    friendsQuery.error ??
    groupsQuery.error

  const refresh = usePullToRefresh([
    suggestionsQuery.refetch,
    meQuery.refetch,
    friendsQuery.refetch,
    groupsQuery.refetch,
  ])

  const isSelected = (suggestion: SuggestionBody) =>
    selected !== null &&
    selected.from.id === suggestion.from.id &&
    selected.to.id === suggestion.to.id &&
    selected.currency === suggestion.currency &&
    selected.group_id === suggestion.group_id &&
    selected.amount_minor === suggestion.amount_minor

  const applySuggestion = (suggestion: SuggestionBody) => {
    if (isSelected(suggestion)) {
      return
    }
    runOrAsk(() => {
      reportSettleUpStart()
      const nextGroupId = suggestion.group_id ?? groupId
      const fields: PaymentDraft = {
        amount: fromMinor(suggestion.amount_minor, suggestion.currency),
        currency: suggestion.currency,
        date: todayISO(),
        fromId: suggestion.from.id,
        notes: "",
        toId: suggestion.to.id,
      }
      setSelected(suggestion)
      setManual(false)
      setThirdParty(false)
      setDirectionPicked(false)
      setFromId(suggestion.from.id)
      setToId(suggestion.to.id)
      setCurrency(suggestion.currency)
      setAmount(fields.amount)
      setDate(fields.date)
      setNotes(fields.notes)
      setPaymentGroupId(nextGroupId)
      setSnapshot(draftKey(fields, nextGroupId))
      setError(null)
    })
  }

  const startManual = () => {
    runOrAsk(() => {
      reportSettleUpStart()
      const manualGroup = groups.find((group) => group.id === groupId)
      const manualCurrency = paymentCurrency(
        manualGroup?.default_currency,
        me?.default_currency
      )
      const sides = pickedPerson({
        directionPicked: false,
        draft: {
          amount: "",
          currency: manualCurrency,
          date: todayISO(),
          fromId: "",
          notes: "",
          toId: "",
        },
        groupId,
        meId,
        personId: personId ?? "",
        suggestions,
      })
      const fields: PaymentDraft = {
        amount: "",
        currency: manualCurrency,
        date: todayISO(),
        fromId: sides.fromId,
        notes: "",
        toId: sides.toId,
      }
      setManual(true)
      setSelected(null)
      setThirdParty(false)
      setDirectionPicked(false)
      setFromId(fields.fromId)
      setToId(fields.toId)
      setCurrency(fields.currency)
      setAmount("")
      setDate(fields.date)
      setNotes(fields.notes)
      setPaymentGroupId(groupId)
      setSnapshot(draftKey(fields, groupId))
      setError(null)
    })
  }

  const onDateChange = (event: DateTimePickerEvent, next?: Date) => {
    if (Platform.OS === "android") {
      setPickerOpen(false)
    }
    if (event.type === "set" && next) {
      setDate(dateToISO(next))
    }
  }

  const save = async () => {
    if (savingRef.current) {
      return
    }
    if (!check.ok) {
      setError(check.message)
      return
    }

    savingRef.current = true
    setSaving(true)
    setError(null)
    Keyboard.dismiss()
    try {
      const response = payment
        ? await updatePayment.mutateAsync({
            data: check.body,
            expenseId: payment.id,
          })
        : await createPayment.mutateAsync({ data: check.body })
      if (!successData(response.data)) {
        throw new Error("ChipIn couldn't record that payment.")
      }
      void queryClient.invalidateQueries()
      const paidGroup = groups.find((group) => group.id === paymentGroupId)
      const line = payment
        ? null
        : recordedForPayment({
            currency: check.body.currency,
            group: paidGroup
              ? {
                  name: paidGroup.name,
                  simplified: paidGroup.simplify_debts === true,
                }
              : null,
            groupId: paymentGroupId,
            iPaid,
            meId,
            otherId,
            otherName: otherName ?? "",
            paymentMinor: check.body.amount_minor,
            personal: meInvolved,
            suggestions: suggestionsQuery.isSuccess ? suggestions : null,
          })
      toast.show({
        amount: line?.amount ?? undefined,
        amountSuffix: line?.suffix,
        check: true,
        message: line ? line.prefix : "Payment updated",
      })
      disablePrevention()
      onClose()
    } catch (caught) {
      setError(describeError(caught, "ChipIn couldn't record that payment."))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const dateValue = parseISODate(date) ?? new Date()

  return (
    <View style={{ flex: 1 }}>
      <Screen
        contentStyle={
          formVisible
            ? { paddingBottom: FORM_BOTTOM_GAP + footerHeight }
            : undefined
        }
        refresh={refresh}
        scrollRef={scrollRef}
      >
        {/* Frozen while a save runs: touches and assistive edits cannot reach
            the draft, so what was submitted is what lands. The pinned footer
            keeps its own buttons. */}
        <View
          accessibilityElementsHidden={saving}
          importantForAccessibility={saving ? "no-hide-descendants" : "auto"}
          pointerEvents={saving ? "none" : "auto"}
          style={{ flexGrow: 1, gap: 20 }}
        >
          <ScreenHeader
            onBack={attemptClose}
            subtitle={contextGroup?.name}
            title={payment ? "Edit payment" : "Settle up"}
          />

          {loadError ? (
            <ErrorNotice
              message={describeError(loadError)}
              onRetry={refresh.retry}
            />
          ) : null}

          {payment === null && suggestionsQuery.isLoading ? (
            <SuggestionRowsSkeleton />
          ) : null}

          {payment === null ? (
            <View style={{ gap: 10 }}>
              {!suggestionsQuery.isLoading &&
              !suggestionsQuery.isError &&
              visibleSuggestions.length === 0 ? (
                <AppText tone="muted" variant="small">
                  Nothing outstanding right now.
                </AppText>
              ) : null}

              <View>
                {visibleSuggestions.map((suggestion, index) => {
                  const line = suggestionLine(suggestion, meId)
                  const active = isSelected(suggestion)
                  const groupName = suggestion.group_id
                    ? (groups.find((group) => group.id === suggestion.group_id)
                        ?.name ?? "Group")
                    : "Direct"

                  return (
                    <View
                      key={`${suggestion.from.id}-${suggestion.to.id}-${suggestion.currency}-${suggestion.group_id ?? "direct"}`}
                    >
                      {index > 0 ? <Divider /> : null}
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{
                          disabled: saving,
                          selected: active,
                        }}
                        disabled={saving}
                        onPress={() => applySuggestion(suggestion)}
                        style={({ pressed }) => ({
                          ...SUGGESTION_ROW,
                          backgroundColor: active
                            ? colors.accentSoft
                            : "transparent",
                          opacity: pressed ? 0.75 : 1,
                        })}
                        testID="suggestion-row"
                      >
                        <Avatar
                          id={line.other.id}
                          isPlaceholder={line.other.is_placeholder}
                          name={line.other.name}
                          size={SUGGESTION_AVATAR_SIZE}
                        />
                        <View style={{ flex: 1, gap: SUGGESTION_TEXT_GAP }}>
                          <AppText variant="small">
                            {line.beforeName ? `${line.beforeName} ` : ""}
                            <AppText
                              style={{ fontFamily: fonts.bodyMedium }}
                              variant="small"
                            >
                              {displayName(line.other, meId)}
                            </AppText>
                            {line.afterName ? ` ${line.afterName} ` : " "}
                            <Money
                              amountMinor={suggestion.amount_minor}
                              currency={suggestion.currency}
                              tone={line.iOwe ? "owe" : "owed"}
                            />
                          </AppText>
                          <AppText tone="muted" variant="caption">
                            {groupName}
                          </AppText>
                        </View>
                        <Ionicons
                          color={colors.muted}
                          name="chevron-forward"
                          size={SUGGESTION_CHEVRON_SIZE}
                        />
                      </Pressable>
                    </View>
                  )
                })}
              </View>

              <Button
                disabled={!setupReady || saving}
                label="Other payment"
                onPress={startManual}
                variant={manual ? "secondary" : "ghost"}
              />
            </View>
          ) : null}

          {formVisible ? (
            <View
              onLayout={(event) => {
                remember("form")(event)
                if (formRevealed.current) {
                  return
                }
                formRevealed.current = true
                scrollRef.current?.scrollTo({
                  animated: true,
                  y: Math.max(0, event.nativeEvent.layout.y - 16),
                })
              }}
              style={{ gap: 14 }}
            >
              {editingForeign || thirdParty ? (
                <View style={peopleRowFrame(stacked)}>
                  <PersonField
                    disabledId={toId}
                    label="From"
                    meId={meId}
                    onChange={setFromId}
                    people={people}
                    value={fromId}
                  />
                  <PersonField
                    disabledId={fromId}
                    label="To"
                    meId={meId}
                    onChange={setToId}
                    people={people}
                    value={toId}
                  />
                </View>
              ) : (
                <>
                  <View
                    style={{
                      backgroundColor: colors.cardAlt,
                      borderRadius: radii.control,
                      flexDirection: "row",
                      gap: 4,
                      padding: 4,
                    }}
                  >
                    {[
                      {
                        label: `I paid ${otherName ?? "them"}`,
                        value: true,
                      },
                      {
                        label: `${otherName ?? "They"} paid me`,
                        value: false,
                      },
                    ].map((option) => {
                      const active = iPaid === option.value
                      return (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{
                            disabled: saving,
                            selected: active,
                          }}
                          disabled={saving}
                          key={option.label}
                          onPress={() => setDirection(option.value)}
                          style={({ pressed }) => ({
                            alignItems: "center",
                            backgroundColor: active
                              ? colors.card
                              : "transparent",
                            borderRadius: radii.control,
                            flex: 1,
                            justifyContent: "center",
                            minHeight: 44,
                            opacity: pressed ? 0.7 : 1,
                            paddingHorizontal: 8,
                          })}
                        >
                          <AppText
                            numberOfLines={2}
                            style={{
                              fontFamily: active
                                ? fonts.bodyMedium
                                : fonts.body,
                              textAlign: "center",
                            }}
                            variant="small"
                          >
                            {option.label}
                          </AppText>
                        </Pressable>
                      )
                    })}
                  </View>
                  {!selected && personId === null && (manual || payment) ? (
                    <PersonField
                      disabledId={meId}
                      label={iPaid ? "Who you paid" : "Who paid you"}
                      meId={meId}
                      onChange={setOtherId}
                      people={people}
                      value={otherId}
                    />
                  ) : null}
                  {balanceDebt && balanceLine && otherPerson ? (
                    <View
                      style={{
                        alignItems: "center",
                        flexDirection: "row",
                        gap: 10,
                      }}
                    >
                      <Avatar
                        id={otherPerson.id}
                        isPlaceholder={otherPerson.is_placeholder}
                        name={otherPerson.name}
                        size={28}
                      />
                      <AppText style={{ flex: 1 }} variant="small">
                        {balanceLine.beforeName
                          ? `${balanceLine.beforeName} `
                          : ""}
                        <AppText
                          style={{ fontFamily: fonts.bodyMedium }}
                          variant="small"
                        >
                          {displayName(otherPerson, meId)}
                        </AppText>
                        {balanceLine.afterName
                          ? ` ${balanceLine.afterName} `
                          : " "}
                        <Money
                          amountMinor={balanceDebt.amount_minor}
                          currency={balanceDebt.currency}
                          tone={balanceLine.iOwe ? "owe" : "owed"}
                        />
                      </AppText>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ disabled: saving }}
                        disabled={saving}
                        hitSlop={8}
                        onPress={() =>
                          setAmount(
                            fromMinor(
                              balanceDebt.amount_minor,
                              balanceDebt.currency
                            )
                          )
                        }
                        style={({ pressed }) => ({
                          opacity: pressed ? 0.6 : 1,
                        })}
                      >
                        <AppText tone="accent" variant="small">
                          Use{" "}
                          {formatMoney(
                            balanceDebt.amount_minor,
                            balanceDebt.currency
                          )}
                        </AppText>
                      </Pressable>
                    </View>
                  ) : null}
                </>
              )}

              {manual && !selected && !payment && paymentGroupId !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saving }}
                  disabled={saving}
                  hitSlop={8}
                  onPress={toggleThirdParty}
                  style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
                >
                  <AppText tone="accent" variant="small">
                    {thirdParty
                      ? "Paid between me and them"
                      : "Someone else paid"}
                  </AppText>
                </Pressable>
              ) : null}

              <View
                onLayout={remember("amount", "form")}
                style={{
                  flexDirection: "row",
                  alignItems: "flex-end",
                  gap: 10,
                }}
              >
                <TextField
                  keyboardType="decimal-pad"
                  label="Amount"
                  mono
                  editable={!saving}
                  onChangeText={(value) => {
                    setAmount(value)
                    setError(null)
                  }}
                  onBlur={releaseOnBlur("amount")}
                  onFocus={revealOnFocus("amount")}
                  placeholder="0.00"
                  prefix={amount === "" ? undefined : currencySymbol(currency)}
                  style={{ flex: 1 }}
                  value={amount}
                />
                <CurrencyPicker
                  compact
                  disabled={saving}
                  onChange={setCurrency}
                  value={currency}
                />
              </View>

              {warnings.amount ? (
                <PaymentWarning>{warnings.amount}</PaymentWarning>
              ) : null}

              <View style={{ gap: 6 }}>
                <AppText tone="muted" variant="small">
                  Date
                </AppText>
                <View
                  style={{ alignItems: "center", flexDirection: "row", gap: 8 }}
                >
                  {Platform.OS === "ios" ? (
                    <View
                      style={{
                        alignItems: "center",
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        borderRadius: radii.control,
                        borderWidth: 1,
                        flexDirection: "row",
                        flex: 1,
                        minHeight: 50,
                        paddingHorizontal: 14,
                      }}
                    >
                      <Ionicons
                        color={colors.muted}
                        name="calendar-outline"
                        size={18}
                      />
                      <DateTimePicker
                        display="compact"
                        mode="date"
                        onChange={onDateChange}
                        value={dateValue}
                      />
                    </View>
                  ) : (
                    <Pressable
                      accessibilityLabel="Payment date"
                      accessibilityRole="button"
                      accessibilityState={{ disabled: saving }}
                      disabled={saving}
                      onPress={() => setPickerOpen(true)}
                      style={({ pressed }) => ({
                        alignItems: "center",
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        borderRadius: radii.control,
                        borderWidth: 1,
                        flexDirection: "row",
                        flex: 1,
                        gap: 10,
                        minHeight: 50,
                        opacity: pressed ? 0.65 : 1,
                        paddingHorizontal: 14,
                      })}
                    >
                      <AppText style={{ flex: 1 }}>
                        {formatLongDate(dateValue)}
                      </AppText>
                      <Ionicons
                        color={colors.muted}
                        name="calendar-outline"
                        size={18}
                      />
                    </Pressable>
                  )}
                </View>
                <View
                  style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                >
                  {[
                    { label: "Today", value: todayISO() },
                    { label: "Yesterday", value: offsetDateISO(-1) },
                  ].map((option) => (
                    <Chip
                      key={option.label}
                      label={option.label}
                      onPress={() => setDate(option.value)}
                      selected={date === option.value}
                    />
                  ))}
                </View>
                {warnings.date ? (
                  <PaymentWarning>{warnings.date}</PaymentWarning>
                ) : null}
                {pickerOpen && Platform.OS === "android" ? (
                  <DateTimePicker
                    display="default"
                    mode="date"
                    onChange={onDateChange}
                    value={dateValue}
                  />
                ) : null}
              </View>

              <View onLayout={remember("note", "form")}>
                <TextField
                  editable={!saving}
                  label="Note (optional)"
                  onChangeText={setNotes}
                  onBlur={releaseOnBlur("note")}
                  onFocus={revealOnFocus("note")}
                  placeholder="Thanks"
                  value={notes}
                />
              </View>

              {error ? <ErrorNotice message={error} /> : null}
            </View>
          ) : null}
        </View>
      </Screen>

      {formVisible ? (
        <View
          onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={footerFrame(colors, insets.bottom, keyboardHeight)}
        >
          <View style={[contentColumn, { gap: 6 }]}>
            <View style={FOOTER_ACTIONS}>
              <Button
                disabled={saving}
                label="Cancel"
                onPress={attemptClose}
                variant="ghost"
              />
              <Button
                accessibilityHint={
                  !check.ok && Platform.OS === "ios" ? check.message : undefined
                }
                disabled={!canSubmit || saving}
                label={
                  payment
                    ? "Save payment"
                    : check.ok && amountResult.ok
                      ? "Record " +
                        formatMoney(amountResult.amountMinor, currency) +
                        " payment"
                      : "Record payment"
                }
                loading={saving}
                onPress={() => void save()}
                style={{ flex: 1 }}
              />
            </View>
            {check.ok ? null : (
              <AppText
                accessibilityLiveRegion="polite"
                style={{ paddingHorizontal: 20, textAlign: "center" }}
                tone="muted"
                variant="small"
              >
                {check.message}
              </AppText>
            )}
          </View>
        </View>
      ) : null}
    </View>
  )
}

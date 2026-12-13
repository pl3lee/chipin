import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import type {
  Expense,
  Person,
  SuggestionBody,
} from "@chipin/core/generated/model"
import { DEFAULT_CURRENCY, fromMinor } from "@chipin/core/money"
import {
  type PaymentDraft,
  paymentPeople,
  suggestionLine,
  validatePaymentDraft,
} from "@chipin/core/payment-draft"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useQueryClient } from "@tanstack/react-query"
import { useMemo, useRef, useState } from "react"
import type { ViewStyle } from "react-native"
import { Platform, Pressable, View } from "react-native"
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

const withPinned = (
  people: readonly Person[],
  pinned: Person | undefined
): Person[] =>
  pinned
    ? [pinned, ...people.filter((person) => person.id !== pinned.id)]
    : [...people]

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
const PERSON_ARROW_SIZE = 16
const PERSON_ARROW_MARGIN = 17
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

const arrowFrame = (stacked: boolean): ViewStyle =>
  stacked ? { alignSelf: "center" } : { marginBottom: PERSON_ARROW_MARGIN }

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

const suggestionParams = (groupId: string | null, personId: string | null) =>
  groupId === null && personId === null
    ? undefined
    : {
        ...(groupId === null ? {} : { group_id: groupId }),
        ...(personId === null ? {} : { person_id: personId }),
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
  const stacked = useStackedRows()

  return (
    <View style={{ gap: FORM_GAP }}>
      <View style={peopleRowFrame(stacked)}>
        <View style={{ flex: 1 }}>
          <TextFieldSkeleton label={30} />
        </View>
        <View style={arrowFrame(stacked)}>
          <SkeletonBlock
            height={PERSON_ARROW_SIZE}
            radius={8}
            width={PERSON_ARROW_SIZE}
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextFieldSkeleton label={18} />
        </View>
      </View>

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
  const suggestionsQuery = useGetV1SettleUp(
    suggestionParams(groupId, personId),
    { query: { enabled: payment === null, subscribed } }
  )
  const createPayment = usePostV1Payments()
  const updatePayment = usePutV1PaymentsByExpenseId()

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const suggestions =
    successData(suggestionsQuery.data?.data)?.suggestions ?? []

  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState<SuggestionBody | null>(null)
  const [fromId, setFromId] = useState(payer?.id ?? "")
  const [toId, setToId] = useState(receiver?.id ?? "")
  const [amount, setAmount] = useState(
    payment ? fromMinor(payment.total_minor, payment.currency) : ""
  )
  const [currency, setCurrency] = useState(
    payment?.currency ?? DEFAULT_CURRENCY
  )
  const [date, setDate] = useState(() => payment?.date ?? todayISO())
  const [notes, setNotes] = useState(payment?.notes ?? "")
  const [paymentGroupId, setPaymentGroupId] = useState<string | null>(
    payment?.group_id ?? groupId
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [footerHeight, setFooterHeight] = useState(0)
  const formRevealed = useRef(false)
  const settleUpStartReported = useRef(false)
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
  const fullAmountPending =
    selected !== null &&
    !(
      amountResult.ok &&
      amountResult.amountMinor === selected.amount_minor &&
      currency === selected.currency
    )
  const draft: PaymentDraft = { amount, currency, date, fromId, notes, toId }
  const check = validatePaymentDraft(draft, paymentGroupId)
  const formVisible = payment !== null || manual || selected !== null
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

  const applySuggestion = (suggestion: SuggestionBody) => {
    reportSettleUpStart()
    setSelected(suggestion)
    setManual(false)
    setFromId(suggestion.from.id)
    setToId(suggestion.to.id)
    setCurrency(suggestion.currency)
    setAmount(fromMinor(suggestion.amount_minor, suggestion.currency))
    setPaymentGroupId(suggestion.group_id ?? groupId)
    setError(null)
  }

  const startManual = () => {
    reportSettleUpStart()
    setManual(true)
    setSelected(null)
    setFromId(meId)
    setToId(personId ?? "")
    setCurrency(
      contextGroup?.default_currency ?? me?.default_currency ?? DEFAULT_CURRENCY
    )
    setAmount("")
    setError(null)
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
    if (!check.ok) {
      setError(check.message)
      return
    }

    setSaving(true)
    setError(null)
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
      await queryClient.invalidateQueries()
      onClose()
    } catch (caught) {
      setError(describeError(caught, "ChipIn couldn't record that payment."))
    } finally {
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
        <ScreenHeader
          onBack={onClose}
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
            {!suggestionsQuery.isLoading && suggestions.length === 0 ? (
              <AppText tone="muted" variant="small">
                Nothing outstanding right now.
              </AppText>
            ) : null}

            <View>
              {suggestions.map((suggestion, index) => {
                const line = suggestionLine(suggestion, meId)
                const active =
                  selected?.from.id === suggestion.from.id &&
                  selected?.to.id === suggestion.to.id &&
                  selected?.amount_minor === suggestion.amount_minor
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
                      accessibilityState={{ selected: active }}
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
              label="Record a manual payment"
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
            {/* On a phone column, or at big text, two name selects cannot share a
              row without cutting the name, so they stack with the arrow down. */}
            <View style={peopleRowFrame(stacked)}>
              <PersonField
                disabledId={toId}
                label="From"
                meId={meId}
                onChange={setFromId}
                people={manual ? people : withPinned(people, selected?.from)}
                value={fromId}
              />
              <Ionicons
                color={colors.muted}
                name={stacked ? "arrow-down" : "arrow-forward"}
                size={PERSON_ARROW_SIZE}
                style={arrowFrame(stacked)}
              />
              <PersonField
                disabledId={fromId}
                label="To"
                meId={meId}
                onChange={setToId}
                people={manual ? people : withPinned(people, selected?.to)}
                value={toId}
              />
            </View>

            <View
              onLayout={remember("amount", "form")}
              style={{ flexDirection: "row", alignItems: "flex-end", gap: 10 }}
            >
              <TextField
                keyboardType="decimal-pad"
                label="Amount"
                mono
                onChangeText={(value) => {
                  setAmount(value)
                  setError(null)
                }}
                onBlur={releaseOnBlur("amount")}
                onFocus={revealOnFocus("amount")}
                placeholder="0.00"
                style={{ flex: 1 }}
                value={amount}
              />
              <CurrencyPicker compact onChange={setCurrency} value={currency} />
            </View>

            {fullAmountPending && selected ? (
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => {
                  setAmount(fromMinor(selected.amount_minor, selected.currency))
                  setCurrency(selected.currency)
                }}
                style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
              >
                <AppText tone="muted" variant="small">
                  Use full{" "}
                  <Money
                    amountMinor={selected.amount_minor}
                    currency={selected.currency}
                    tone="muted"
                  />
                </AppText>
              </Pressable>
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
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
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
      </Screen>

      {formVisible ? (
        <View
          onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
          style={footerFrame(colors, insets.bottom, keyboardHeight)}
        >
          <View style={[contentColumn, { gap: 6 }]}>
            {check.ok ? null : (
              <AppText
                accessibilityLiveRegion="polite"
                style={{ paddingHorizontal: 20 }}
                tone="muted"
                variant="small"
              >
                {check.message}
              </AppText>
            )}
            <View style={FOOTER_ACTIONS}>
              <Button
                disabled={saving}
                label="Cancel"
                onPress={onClose}
                variant="ghost"
              />
              <Button
                disabled={!canSubmit}
                label={payment ? "Save payment" : "Record payment"}
                loading={saving}
                onPress={() => void save()}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}

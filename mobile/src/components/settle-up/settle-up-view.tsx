import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { todayISO } from "@chipin/core/date"
import type { Expense, SuggestionBody } from "@chipin/core/generated/model"
import { currencySymbol, formatMoney, fromMinor } from "@chipin/core/money"
import {
  blankDraft,
  type DraftCommit,
  draftKey,
  editDraft,
  isDraftDirty,
  manualDraft,
  type PaymentDraft,
  type PersonalDraft,
  paymentAccountError,
  paymentForm,
  paymentParties,
  paymentPartiesError,
  paymentPeople,
  paymentProjection,
  pickedPerson,
  recordedForPayment,
  suggestionDraft,
  suggestionLine,
  suggestionsForPerson,
  swappedSides,
  thirdPartyToggle,
  validatePaymentDraft,
} from "@chipin/core/payment-draft"
import { displayName } from "@chipin/core/person"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useNavigation, usePreventRemove, useRouter } from "expo-router"
import type { ReactNode } from "react"
import { useMemo, useRef, useState } from "react"
import type { ViewStyle } from "react-native"
import {
  Alert,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"
import { Avatar } from "@/components/avatar"
import { Button, ButtonSkeleton } from "@/components/button"
import {
  CurrencyPicker,
  CurrencyPickerSkeleton,
} from "@/components/currency-picker"
import { Divider } from "@/components/divider"
import { ErrorNotice } from "@/components/error-notice"
import { DateRow } from "@/components/expense-editor/date-row"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { Money } from "@/components/money"
import { ContentColumn, Screen } from "@/components/screen"
import {
  SkeletonBlock,
  SkeletonCircle,
  SkeletonText,
} from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField, TextFieldSkeleton } from "@/components/text-field"
import { TextLink } from "@/components/text-link"
import { useSessionToast } from "@/components/toast"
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
import {
  getConversionSession,
  useConversionSession,
} from "@/lib/conversion-session"
import { describeError } from "@/lib/errors"
import { usePullToRefresh } from "@/lib/use-pull-to-refresh"
import { useScreenSubscribed } from "@/lib/use-screen-subscribed"
import { reportTelemetry } from "@/telemetry/report"
import { useStackedRows } from "@/theme/layout"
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

const peopleRowFrame = (stacked: boolean): ViewStyle => ({
  alignItems: stacked ? "stretch" : "flex-end",
  flexDirection: stacked ? "column" : "row",
  gap: 8,
})

const FOOTER_ACTIONS: ViewStyle = {
  flexDirection: "row",
  gap: 10,
}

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
  return (
    <FormFooter>
      <View style={FOOTER_ACTIONS}>
        <ButtonSkeleton width={CANCEL_WIDTH} />
        <View style={{ flex: 1 }}>
          <ButtonSkeleton />
        </View>
      </View>
    </FormFooter>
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
    <Screen
      footer={paymentQuery.isLoading ? <SettleUpFooterSkeleton /> : undefined}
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
  const router = useRouter()
  const navigation = useNavigation()
  const sessionOwner = useConversionSession()
  const queryClient = useQueryClient()
  const { colors, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const stacked = useStackedRows()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)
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
  const suggestionData = successData(suggestionsQuery.data?.data)
  const suggestions = suggestionData?.suggestions ?? []
  const visibleSuggestions = suggestionsForPerson(suggestions, personId)

  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState<SuggestionBody | null>(null)
  const [thirdParty, setThirdParty] = useState(false)
  const [personal, setPersonal] = useState<PersonalDraft | null>(null)
  const [directionPicked, setDirectionPicked] = useState(false)
  const [state, setState] = useState<DraftCommit>(() =>
    payment
      ? editDraft(payment, groupId)
      : blankDraft({ groupId, today: todayISO() })
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const showToast = useSessionToast()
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

  const { draft, groupId: paymentGroupId } = state
  const setDraft = (patch: Partial<PaymentDraft>) =>
    setState((current) => ({
      ...current,
      draft: { ...current.draft, ...patch },
    }))
  const { amount, currency, date, fromId, notes, toId } = draft
  const setAmount = (next: string) => setDraft({ amount: next })
  const setCurrency = (next: string) => setDraft({ currency: next })
  const setDate = (next: string) => setDraft({ date: next })
  const setFromId = (next: string) => setDraft({ fromId: next })
  const setNotes = (next: string) => setDraft({ notes: next })
  const setToId = (next: string) => setDraft({ toId: next })

  const contextGroup = groups.find((group) => group.id === paymentGroupId)
  const group = contextGroup
    ? {
        name: contextGroup.name,
        simplified: contextGroup.simplify_debts === true,
      }
    : null
  const participantsQuery = paymentGroupId === null ? friendsQuery : groupsQuery
  const people = useMemo(
    () =>
      paymentPeople({
        friends,
        groupId: paymentGroupId,
        groupMembers: contextGroup?.members ?? null,
        me,
        participantsFailed: participantsQuery.isError,
        payment,
      }),
    [contextGroup, friends, me, payment, paymentGroupId, participantsQuery]
  )
  const amountResult = evaluateAmountExpression(amount, currency)
  const today = todayISO()
  const form = paymentForm({
    draft,
    editing: payment !== null,
    group,
    groupId: paymentGroupId,
    manual,
    meId,
    people,
    personId,
    recorded: payment ? paymentParties(payment) : null,
    selected,
    suggestions,
    thirdParty,
    today,
  })
  const {
    balance: balanceDebt,
    balanceLine,
    canUseBalance,
    formVisible,
    iPaid,
    meInvolved,
    otherId,
    otherName,
    otherPerson,
    personPickerVisible,
    thirdPartyMode,
    warnings,
  } = form
  const setupReady =
    meId !== "" &&
    suggestionsQuery.isSuccess &&
    (groupId === null || groupsQuery.isSuccess)
  const rowsReady = meId !== "" && suggestionsQuery.isSuccess
  const identityBlocked = payment !== null && meId === ""

  const setOtherId = (personId: string) => {
    setDraft(
      pickedPerson({
        directionPicked,
        draft,
        editing: payment !== null,
        groupId: paymentGroupId,
        meId,
        personId,
        suggestions,
      })
    )
  }

  const toggleThirdParty = () => {
    const step = thirdPartyToggle({
      directionPicked,
      draft,
      groupId: paymentGroupId,
      meId,
      personal,
      personId,
      suggestions,
      thirdParty,
    })
    setThirdParty(step.thirdParty)
    setPersonal(step.personal)
    setDirectionPicked(step.directionPicked)
    setDraft({ fromId: step.fromId, toId: step.toId })
  }

  const setDirection = (nextIpaid: boolean) => {
    if (!meInvolved || nextIpaid === iPaid) {
      return
    }
    setDirectionPicked(true)
    setDraft(swappedSides(draft))
  }

  const dirty = isDraftDirty(state.baseline, draft, paymentGroupId)

  const askDiscard = (onDiscard: () => void) => {
    Alert.alert(
      "Discard this payment?",
      undefined,
      [
        { style: "cancel", text: "Keep editing" },
        {
          onPress: () => {
            setState((current) => ({
              ...current,
              baseline: draftKey(current.draft, current.groupId),
            }))
            onDiscard()
          },
          style: "destructive",
          text: "Discard",
        },
      ],
      { cancelable: true }
    )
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
  const projectionInput = check.ok
    ? {
        currency: check.body.currency,
        group,
        groupId: paymentGroupId,
        iPaid,
        meId,
        otherId,
        otherName: otherName ?? "",
        paymentMinor: check.body.amount_minor,
        personal: meInvolved,
        suggestions:
          suggestionsQuery.isSuccess && suggestionData ? suggestions : null,
      }
    : null
  const projection =
    payment === null && manual && selected === null && projectionInput
      ? paymentProjection(projectionInput)
      : null
  const confirmationPerson = (id: string) =>
    people.find((person) => person.id === id) ??
    (otherPerson?.id === id ? otherPerson : null)
  const from = confirmationPerson(fromId)
  const to = confirmationPerson(toId)
  const scopeName =
    paymentGroupId === null
      ? "Direct payment"
      : group?.name || payment?.group_name || "Group payment"

  const partyInvalid =
    !check.ok &&
    (draft.fromId === "" || draft.toId === "" || draft.fromId === draft.toId)
  const amountInvalid = !check.ok && !partyInvalid
  const changeSuggestion = () => {
    runOrAsk(() => {
      setSelected(null)
      setManual(false)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setError(null)
      setState(blankDraft({ groupId, today: todayISO() }))
    })
  }

  const loadError =
    suggestionsQuery.error ??
    meQuery.error ??
    (payment !== null
      ? participantsQuery.error
      : (friendsQuery.error ?? groupsQuery.error))
  const loadErrorMessage = !loadError
    ? null
    : payment !== null && meQuery.error
      ? paymentAccountError
      : meQuery.error
        ? describeError(meQuery.error)
        : payment !== null && participantsQuery.error
          ? paymentPartiesError(paymentGroupId)
          : friendsQuery.error
            ? paymentPartiesError(null)
            : groupsQuery.error && paymentGroupId !== null
              ? paymentPartiesError(paymentGroupId)
              : describeError(loadError)
  const retryLoad = () => {
    if (suggestionsQuery.error) {
      void suggestionsQuery.refetch()
    }
    if (meQuery.error) {
      void meQuery.refetch()
    }
    if (payment !== null) {
      if (participantsQuery.error) {
        void participantsQuery.refetch()
      }
      return
    }
    if (friendsQuery.error) {
      void friendsQuery.refetch()
    }
    if (groupsQuery.error) {
      void groupsQuery.refetch()
    }
  }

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
      setSelected(suggestion)
      setManual(false)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setState(suggestionDraft({ fallbackGroupId: groupId, suggestion, today }))
      setError(null)
    })
  }

  const startManual = () => {
    runOrAsk(() => {
      reportSettleUpStart()
      const manualGroup = groups.find((item) => item.id === groupId)
      setManual(true)
      setSelected(null)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setState(
        manualDraft({
          groupCurrency: manualGroup?.default_currency,
          groupId,
          meId,
          myCurrency: me?.default_currency,
          personId,
          suggestions,
          today,
        })
      )
      setError(null)
    })
  }

  const save = async () => {
    if (
      savingRef.current ||
      getConversionSession() !== sessionOwner ||
      !navigation.isFocused()
    ) {
      return
    }
    if (!check.ok) {
      setError(check.message)
      return
    }
    if (!projectionInput) {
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
      if (getConversionSession() !== sessionOwner) {
        return
      }
      const savedPayment = successData(response.data)
      if (!savedPayment) {
        throw new Error("ChipIn couldn't record that payment.")
      }
      void queryClient.invalidateQueries()
      const line = payment
        ? null
        : recordedForPayment({ ...projectionInput, savedPayment })
      const canViewPayment =
        payment === null && !meInvolved && Boolean(savedPayment.id)
      showToast({
        actions: canViewPayment
          ? [
              {
                label: "View payment",
                onPress: () => router.push(`/expense/${savedPayment.id}`),
              },
            ]
          : undefined,
        amount: line?.amount ?? undefined,
        amountSuffix: line?.suffix,
        check: true,
        message: line ? line.prefix : "Payment updated",
        persistent: canViewPayment ? "payment" : undefined,
      })
      if (navigation.isFocused()) {
        disablePrevention()
        onClose()
      }
    } catch (caught) {
      if (getConversionSession() === sessionOwner) {
        setError(describeError(caught, "ChipIn couldn't record that payment."))
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <SafeAreaView
        edges={["top", "left", "right"]}
        style={{ backgroundColor: colors.page, flex: 1 }}
      >
        <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
          <ContentColumn style={{ flex: 1 }}>
            <View
              style={{ paddingBottom: 8, paddingHorizontal: 20, paddingTop: 8 }}
            >
              <ScreenHeader
                onBack={attemptClose}
                right={
                  payment === null &&
                  formVisible &&
                  !identityBlocked &&
                  (selected !== null ||
                    (manual && visibleSuggestions.length > 0)) ? (
                    <TextLink
                      disabled={saving}
                      onPress={changeSuggestion}
                      tone="accent"
                    >
                      {selected !== null
                        ? "Change suggestion"
                        : "Choose a suggestion"}
                    </TextLink>
                  ) : undefined
                }
                subtitle={contextGroup?.name}
                title={payment ? "Edit payment" : "Settle up"}
              />
            </View>
            <ScrollView
              contentContainerStyle={
                formVisible
                  ? {
                      gap: 20,
                      paddingBottom: FORM_BOTTOM_GAP + footerHeight,
                      paddingHorizontal: 20,
                      paddingTop: 2,
                    }
                  : {
                      gap: 20,
                      paddingBottom: 40 + insets.bottom,
                      paddingHorizontal: 20,
                      paddingTop: 2,
                    }
              }
              keyboardShouldPersistTaps="handled"
              key={refresh.scrollKey}
              ref={scrollRef}
              refreshControl={refresh.control}
              style={{ flex: 1 }}
            >
              {/* Frozen while a save runs: touches and assistive edits cannot
                  reach the draft, so what was submitted is what lands. The
                  pinned footer keeps its own buttons. */}
              <View
                collapsable={false}
                accessibilityElementsHidden={saving}
                importantForAccessibility={
                  saving ? "no-hide-descendants" : "auto"
                }
                pointerEvents={saving ? "none" : "auto"}
                style={{ flexGrow: 1, gap: 20 }}
              >
                {loadErrorMessage ? (
                  <ErrorNotice message={loadErrorMessage} onRetry={retryLoad} />
                ) : null}

                {payment === null &&
                !formVisible &&
                (suggestionsQuery.isLoading || meId === "") ? (
                  <SuggestionRowsSkeleton />
                ) : null}

                {payment === null && !formVisible ? (
                  <View style={{ gap: 10 }}>
                    {rowsReady && visibleSuggestions.length === 0 ? (
                      <AppText tone="muted" variant="small">
                        Nothing outstanding right now.
                      </AppText>
                    ) : null}

                    <View
                      style={
                        visibleSuggestions.length > 0
                          ? {
                              backgroundColor: colors.card,
                              borderColor: colors.border,
                              borderRadius: radii.card,
                              borderWidth: 1,
                              overflow: "hidden",
                            }
                          : undefined
                      }
                    >
                      {(meId === "" ? [] : visibleSuggestions).map(
                        (suggestion, index) => {
                          const line = suggestionLine(suggestion, meId)
                          const active = isSelected(suggestion)
                          const groupName = suggestion.group_id
                            ? (groups.find(
                                (group) => group.id === suggestion.group_id
                              )?.name ?? "Group")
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
                                  paddingHorizontal: 14,
                                })}
                                testID="suggestion-row"
                              >
                                <Avatar
                                  id={line.other.id}
                                  isPlaceholder={line.other.is_placeholder}
                                  name={line.other.name}
                                  size={SUGGESTION_AVATAR_SIZE}
                                />
                                <View
                                  style={{ flex: 1, gap: SUGGESTION_TEXT_GAP }}
                                >
                                  <AppText variant="small">
                                    {line.beforeName
                                      ? `${line.beforeName} `
                                      : ""}
                                    <AppText
                                      style={{ fontFamily: fonts.bodyMedium }}
                                      variant="small"
                                    >
                                      {displayName(line.other, meId)}
                                    </AppText>
                                    {line.afterName
                                      ? ` ${line.afterName} `
                                      : " "}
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
                                  aria-hidden
                                  color={colors.muted}
                                  name="chevron-forward"
                                  size={SUGGESTION_CHEVRON_SIZE}
                                />
                              </Pressable>
                            </View>
                          )
                        }
                      )}
                    </View>

                    <Pressable
                      accessibilityLabel="Other payment"
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: !setupReady || saving,
                      }}
                      disabled={!setupReady || saving}
                      onPress={startManual}
                      style={({ pressed }) => ({
                        alignItems: "center",
                        backgroundColor: colors.card,
                        borderColor: colors.border,
                        borderRadius: radii.card,
                        borderWidth: 1,
                        flexDirection: "row",
                        gap: 10,
                        minHeight: 56,
                        opacity:
                          !setupReady || saving ? 0.55 : pressed ? 0.7 : 1,
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                      })}
                    >
                      <Ionicons
                        color={colors.accent}
                        name="add-circle-outline"
                        size={20}
                      />
                      <AppText style={{ flex: 1 }} variant="body">
                        Other payment
                      </AppText>
                      <Ionicons
                        color={colors.muted}
                        name="chevron-forward"
                        size={18}
                      />
                    </Pressable>
                  </View>
                ) : null}

                {formVisible && identityBlocked && !meQuery.error ? (
                  <SettleUpFormSkeleton />
                ) : null}

                {formVisible && !identityBlocked ? (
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
                    {thirdPartyMode ? (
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
                        {personPickerVisible ? (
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
                            {canUseBalance &&
                            !(
                              amountResult.ok &&
                              amountResult.amountMinor ===
                                balanceDebt.amount_minor &&
                              currency === balanceDebt.currency
                            ) ? (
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
                                  justifyContent: "center",
                                  minHeight: 44,
                                  opacity: pressed ? 0.6 : 1,
                                })}
                              >
                                <AppText tone="accent" variant="small">
                                  {"Use "}
                                  <AppText
                                    style={{ fontFamily: fonts.mono }}
                                    tone="accent"
                                    variant="small"
                                  >
                                    {formatMoney(
                                      balanceDebt.amount_minor,
                                      balanceDebt.currency
                                    )}
                                  </AppText>
                                </AppText>
                              </Pressable>
                            ) : null}
                          </View>
                        ) : null}
                      </>
                    )}

                    {partyInvalid ? (
                      <AppText tone="owe" variant="small">
                        {check.message}
                      </AppText>
                    ) : null}

                    {manual &&
                    !selected &&
                    !payment &&
                    paymentGroupId !== null ? (
                      <TextLink
                        disabled={saving}
                        expanded={thirdParty}
                        onPress={toggleThirdParty}
                        tone="accent"
                      >
                        {thirdParty
                          ? "Back to my payment"
                          : "Someone else paid"}
                      </TextLink>
                    ) : null}

                    <View
                      onLayout={remember("amount", "form")}
                      style={{
                        flexDirection: "row",
                        alignItems: "flex-start",
                        gap: 10,
                      }}
                    >
                      <TextField
                        error={amountInvalid ? check.message : null}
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
                        prefix={
                          amount === "" ? undefined : currencySymbol(currency)
                        }
                        style={{ flex: 1 }}
                        value={amount}
                      />
                      <View style={{ gap: 6 }}>
                        <AppText aria-hidden tone="muted" variant="small">
                          {"\u00a0"}
                        </AppText>
                        <CurrencyPicker
                          compact
                          disabled={saving}
                          onChange={setCurrency}
                          value={currency}
                        />
                      </View>
                    </View>

                    {warnings.amount ? (
                      <PaymentWarning>{warnings.amount}</PaymentWarning>
                    ) : null}
                    {warnings.reverse ? (
                      <PaymentWarning>{warnings.reverse}</PaymentWarning>
                    ) : null}

                    <View style={{ gap: 6 }}>
                      <AppText tone="muted" variant="small">
                        Date
                      </AppText>
                      <DateRow
                        date={date}
                        onChange={(next) => {
                          setDate(next)
                          setError(null)
                        }}
                      />
                      {warnings.date ? (
                        <PaymentWarning>{warnings.date}</PaymentWarning>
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
            </ScrollView>
          </ContentColumn>
          {formVisible ? (
            <View
              onLayout={(event) =>
                setFooterHeight(event.nativeEvent.layout.height)
              }
            >
              <FormFooter>
                {from && to ? (
                  <AppText variant="small">
                    {amountResult.ok
                      ? `${formatMoney(amountResult.amountMinor, currency)} · `
                      : ""}
                    {displayName(from, meId)} to {displayName(to, meId)} ·{" "}
                    {scopeName}
                  </AppText>
                ) : null}
                {projection ? (
                  <AppText tone="muted" variant="small">
                    {projection.prefix}
                    {projection.amount ?? ""}
                    {projection.suffix}
                  </AppText>
                ) : null}
                <View style={FOOTER_ACTIONS}>
                  <Button
                    disabled={saving}
                    label="Cancel"
                    onPress={attemptClose}
                    variant="ghost"
                  />
                  <Button
                    accessibilityHint={
                      !check.ok && Platform.OS === "ios"
                        ? check.message
                        : undefined
                    }
                    disabled={!canSubmit || saving || identityBlocked}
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
              </FormFooter>
            </View>
          ) : null}
        </View>
      </SafeAreaView>
    </View>
  )
}

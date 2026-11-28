import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { Platform, Pressable, View } from "react-native"

import { Avatar } from "@/components/avatar"
import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Money } from "@/components/money"
import { Screen } from "@/components/screen"
import { SkeletonList } from "@/components/skeleton"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  useGetV1Friends,
  useGetV1Groups,
  useGetV1Me,
  useGetV1SettleUp,
  usePostV1Payments,
} from "@/generated/api/client"
import type { Person, SuggestionBody } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { dateToISO, formatLongDate, parseISODate, todayISO } from "@/lib/date"
import { describeError } from "@/lib/errors"
import { DEFAULT_CURRENCY, fromMinor, parseAmount } from "@/lib/money"
import { displayName } from "@/lib/person"
import {
  offsetDateISO,
  type PaymentDraft,
  paymentPeople,
  suggestionPhrase,
  validatePaymentDraft,
} from "@/lib/settle-up"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

import { CurrencyField } from "./currency-field"
import { PersonField } from "./person-field"

const withPinned = (
  people: readonly Person[],
  pinned: Person | undefined
): Person[] =>
  pinned
    ? [pinned, ...people.filter((person) => person.id !== pinned.id)]
    : [...people]

const dateChipStyle = {
  borderRadius: radii.pill,
  borderWidth: 1,
  paddingHorizontal: 14,
  paddingVertical: 8,
}

export function SettleUpView({
  groupId,
  onClose,
  personId,
}: {
  groupId: string | null
  onClose: () => void
  personId: string | null
}) {
  const queryClient = useQueryClient()
  const { colors, fonts } = useTheme()
  const meQuery = useGetV1Me()
  const friendsQuery = useGetV1Friends()
  const groupsQuery = useGetV1Groups({ include_archived: false })
  const suggestionsQuery = useGetV1SettleUp(
    groupId === null && personId === null
      ? undefined
      : {
          ...(groupId === null ? {} : { group_id: groupId }),
          ...(personId === null ? {} : { person_id: personId }),
        }
  )
  const createPayment = usePostV1Payments()

  const me = successData(meQuery.data?.data)
  const meId = me?.id ?? ""
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const suggestions =
    successData(suggestionsQuery.data?.data)?.suggestions ?? []

  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState<SuggestionBody | null>(null)
  const [fromId, setFromId] = useState("")
  const [toId, setToId] = useState("")
  const [amount, setAmount] = useState("")
  const [currency, setCurrency] = useState(DEFAULT_CURRENCY)
  const [date, setDate] = useState(() => todayISO())
  const [notes, setNotes] = useState("")
  const [paymentGroupId, setPaymentGroupId] = useState<string | null>(groupId)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  const contextGroup = groups.find((group) => group.id === paymentGroupId)
  const people = paymentPeople({
    me,
    people: contextGroup ? contextGroup.members : friends,
  })
  const amountResult = parseAmount(amount, currency)
  const amountMinor = amountResult.ok ? amountResult.minor : null
  const fullAmountPending =
    selected !== null &&
    !(
      amountResult.ok &&
      amountResult.minor === selected.amount_minor &&
      currency === selected.currency
    )
  const formVisible = manual || selected !== null
  const canSubmit =
    formVisible &&
    amountMinor !== null &&
    fromId !== "" &&
    toId !== "" &&
    fromId !== toId

  const loadError =
    suggestionsQuery.error ??
    meQuery.error ??
    friendsQuery.error ??
    groupsQuery.error

  const refresh = () => {
    void Promise.all([
      suggestionsQuery.refetch(),
      meQuery.refetch(),
      friendsQuery.refetch(),
      groupsQuery.refetch(),
    ])
  }

  const applySuggestion = (suggestion: SuggestionBody) => {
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
    const draft: PaymentDraft = { amount, currency, date, fromId, notes, toId }
    const check = validatePaymentDraft(draft, paymentGroupId)
    if (!check.ok) {
      setError(check.message)
      return
    }

    setSaving(true)
    setError(null)
    try {
      const response = await createPayment.mutateAsync({ data: check.body })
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
    <Screen
      onRefresh={refresh}
      refreshing={
        suggestionsQuery.isFetching ||
        meQuery.isFetching ||
        friendsQuery.isFetching ||
        groupsQuery.isFetching
      }
    >
      <ScreenHeader
        onBack={onClose}
        subtitle={contextGroup?.name}
        title="Settle up"
      />

      {loadError ? (
        <ErrorNotice message={describeError(loadError)} onRetry={refresh} />
      ) : null}

      {suggestionsQuery.isLoading ? <SkeletonList rows={2} /> : null}

      <View style={{ gap: 10 }}>
        {!suggestionsQuery.isLoading && suggestions.length === 0 ? (
          <AppText tone="muted" variant="small">
            Nothing outstanding right now.
          </AppText>
        ) : null}

        {suggestions.map((suggestion) => {
          const phrase = suggestionPhrase(suggestion.from.id, meId)
          const other = phrase.iOwe ? suggestion.to : suggestion.from
          const active =
            selected?.from.id === suggestion.from.id &&
            selected?.to.id === suggestion.to.id &&
            selected?.amount_minor === suggestion.amount_minor
          const groupName = suggestion.group_id
            ? (groups.find((group) => group.id === suggestion.group_id)?.name ??
              "Group")
            : "Direct"

          return (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              key={`${suggestion.from.id}-${suggestion.to.id}-${suggestion.currency}-${suggestion.group_id ?? "direct"}`}
              onPress={() => applySuggestion(suggestion)}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: active ? colors.accentSoft : colors.card,
                borderColor: active ? colors.accent : colors.border,
                borderRadius: radii.card,
                borderWidth: 1,
                flexDirection: "row",
                gap: 10,
                opacity: pressed ? 0.75 : 1,
                paddingHorizontal: 12,
                paddingVertical: 10,
              })}
            >
              <Avatar
                id={other.id}
                isPlaceholder={other.is_placeholder}
                name={other.name}
                size={28}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <AppText variant="small">
                  {phrase.beforeName ? `${phrase.beforeName} ` : ""}
                  <AppText
                    style={{ fontFamily: fonts.bodyMedium }}
                    variant="small"
                  >
                    {displayName(other, meId)}
                  </AppText>
                  {phrase.afterName ? ` ${phrase.afterName} ` : " "}
                  <Money
                    amountMinor={suggestion.amount_minor}
                    currency={suggestion.currency}
                    tone={phrase.iOwe ? "owe" : "owed"}
                  />
                </AppText>
                <AppText tone="muted" variant="caption">
                  {groupName}
                </AppText>
              </View>
              <Ionicons color={colors.muted} name="chevron-forward" size={16} />
            </Pressable>
          )
        })}

        <Button
          label="Record a manual payment"
          onPress={startManual}
          variant={manual ? "secondary" : "ghost"}
        />
      </View>

      {formVisible ? (
        <View style={{ gap: 14 }}>
          <View
            style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}
          >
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
              name="arrow-forward"
              size={16}
              style={{ marginBottom: 17 }}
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
            style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}
          >
            <TextField
              keyboardType="decimal-pad"
              label="Amount"
              onChangeText={(value) => {
                setAmount(value)
                setError(null)
              }}
              placeholder="0.00"
              style={{ flex: 1 }}
              value={amount}
            />
            <View style={{ width: 108 }}>
              <CurrencyField onChange={setCurrency} value={currency} />
            </View>
          </View>

          {fullAmountPending && selected ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() =>
                setAmount(fromMinor(selected.amount_minor, selected.currency))
              }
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
                  <AppText style={{ flex: 1 }}>
                    {date === todayISO() ? "Today" : formatLongDate(dateValue)}
                  </AppText>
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
                    {date === todayISO() ? "Today" : formatLongDate(dateValue)}
                  </AppText>
                  <Ionicons
                    color={colors.muted}
                    name="calendar-outline"
                    size={18}
                  />
                </Pressable>
              )}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              {[
                { label: "Today", value: todayISO() },
                { label: "Yesterday", value: offsetDateISO(-1) },
              ].map((option) => {
                const active = date === option.value
                return (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    key={option.label}
                    onPress={() => setDate(option.value)}
                    style={({ pressed }) => ({
                      ...dateChipStyle,
                      backgroundColor: active ? colors.cardAlt : "transparent",
                      borderColor: active ? colors.border : "transparent",
                      opacity: pressed ? 0.65 : 1,
                    })}
                  >
                    <AppText tone={active ? "ink" : "muted"} variant="small">
                      {option.label}
                    </AppText>
                  </Pressable>
                )
              })}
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

          <TextField
            label="Note (optional)"
            onChangeText={setNotes}
            placeholder="Thanks"
            value={notes}
          />

          {error ? <ErrorNotice message={error} /> : null}

          <View style={{ flexDirection: "row", gap: 10 }}>
            <Button
              disabled={saving}
              label="Cancel"
              onPress={onClose}
              style={{ flex: 1 }}
              variant="secondary"
            />
            <Button
              disabled={!canSubmit}
              label="Record payment"
              loading={saving}
              onPress={() => void save()}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      ) : null}
    </Screen>
  )
}

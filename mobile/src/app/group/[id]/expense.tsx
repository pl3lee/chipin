import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useQueryClient } from "@tanstack/react-query"
import { useLocalSearchParams, useRouter } from "expo-router"
import { useState } from "react"
import { Platform, Pressable, View } from "react-native"

import { Button } from "@/components/button"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { Screen } from "@/components/screen"
import { AppText } from "@/components/text"
import { TextField } from "@/components/text-field"
import {
  useGetV1GroupsByGroupId,
  useGetV1Me,
  usePostV1Expenses,
} from "@/generated/api/client"
import type { Input } from "@/generated/api/model"
import { successData } from "@/lib/api-response"
import { dateToISO, formatLongDate, todayISO } from "@/lib/date"
import { describeError } from "@/lib/errors"
import { parseAmount } from "@/lib/money"
import { pluralize } from "@/lib/plural"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"

export default function AddExpenseScreen() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const { colors } = useTheme()
  const params = useLocalSearchParams<{ id: string }>()
  const groupId = typeof params.id === "string" ? params.id : ""

  const groupQuery = useGetV1GroupsByGroupId(groupId)
  const meQuery = useGetV1Me()
  const createExpense = usePostV1Expenses()

  const [description, setDescription] = useState("")
  const [amount, setAmount] = useState("")
  const [date, setDate] = useState(() => {
    const today = todayISO()
    const parts = today.split("-")
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]))
  })
  const [pickerOpen, setPickerOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const group = successData(groupQuery.data?.data)
  const me = successData(meQuery.data?.data)
  const members = group?.members ?? []
  const currency = group?.default_currency ?? "USD"
  const loadError = groupQuery.error ?? meQuery.error

  const retry = () => {
    void Promise.all([groupQuery.refetch(), meQuery.refetch()])
  }

  const onDateChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (Platform.OS === "android") {
      setPickerOpen(false)
    }
    if (event.type === "set" && selected) {
      setDate(selected)
    }
  }

  const save = async () => {
    if (!group || !me || createExpense.isPending) {
      return
    }

    const trimmed = description.trim()
    if (trimmed === "") {
      setError("Add a description.")
      return
    }

    const parsed = parseAmount(amount, currency)
    if (!parsed.ok) {
      setError(parsed.message)
      return
    }

    const payload: Input = {
      date: dateToISO(date),
      description: trimmed,
      group_id: group.id,
      currency,
      notes: "",
      payers: [{ paid_minor: parsed.minor, person_id: me.id }],
      repeat: "none",
      split: {
        method: "equal",
        participants: members.map((member) => ({ person_id: member.id })),
      },
      total_minor: parsed.minor,
    }

    setError(null)
    try {
      await createExpense.mutateAsync({ data: payload })
      await queryClient.invalidateQueries()
      router.back()
    } catch (caught) {
      setError(describeError(caught, "Could not save that expense."))
    }
  }

  const isToday = dateToISO(date) === todayISO()

  return (
    <Screen>
      <ScreenHeader
        onBack={() => router.back()}
        subtitle={group?.name}
        title="Add expense"
      />

      {loadError ? (
        <ErrorNotice message={describeError(loadError)} onRetry={retry} />
      ) : null}
      {error ? <ErrorNotice message={error} /> : null}

      <View style={{ gap: 16 }}>
        <TextField
          autoCapitalize="sentences"
          autoCorrect
          autoFocus
          label="Description"
          onChangeText={(value) => {
            setDescription(value)
            setError(null)
          }}
          placeholder="Dinner"
          value={description}
        />

        <TextField
          keyboardType="decimal-pad"
          label="Amount"
          onChangeText={(value) => {
            setAmount(value)
            setError(null)
          }}
          placeholder="0.00"
          suffix={currency}
          value={amount}
        />

        <View style={{ gap: 6 }}>
          <AppText tone="muted" variant="small">
            Date
          </AppText>
          {Platform.OS === "ios" ? (
            <View
              style={{
                alignItems: "center",
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: radii.control,
                borderWidth: 1,
                flexDirection: "row",
                minHeight: 50,
                paddingHorizontal: 14,
              }}
            >
              <AppText style={{ flex: 1 }}>
                {isToday ? "Today" : formatLongDate(date)}
              </AppText>
              <DateTimePicker
                display="compact"
                mode="date"
                onChange={onDateChange}
                value={date}
              />
            </View>
          ) : (
            <Pressable
              accessibilityLabel="Date"
              accessibilityRole="button"
              onPress={() => setPickerOpen(true)}
              style={({ pressed }) => ({
                alignItems: "center",
                backgroundColor: colors.card,
                borderColor: colors.border,
                borderRadius: radii.control,
                borderWidth: 1,
                flexDirection: "row",
                gap: 10,
                minHeight: 50,
                opacity: pressed ? 0.65 : 1,
                paddingHorizontal: 14,
              })}
            >
              <AppText style={{ flex: 1 }}>
                {isToday ? "Today" : formatLongDate(date)}
              </AppText>
              <Ionicons
                color={colors.muted}
                name="calendar-outline"
                size={20}
              />
            </Pressable>
          )}
          {pickerOpen && Platform.OS === "android" ? (
            <DateTimePicker
              display="default"
              mode="date"
              onChange={onDateChange}
              value={date}
            />
          ) : null}
        </View>

        <AppText tone="muted" variant="small">
          Paid by you, split equally between{" "}
          {pluralize(Math.max(members.length, 1), "person", "people")}.
        </AppText>
      </View>

      <Button
        disabled={!group || !me}
        label="Save expense"
        loading={createExpense.isPending}
        onPress={() => void save()}
      />
    </Screen>
  )
}

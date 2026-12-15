import {
  clearExpenseSearchFilters,
  expenseSearchClearFiltersLabel,
  expenseSearchDateError,
} from "@chipin/core/expense-search"
import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import { useEffect, useState } from "react"
import {
  Platform,
  Pressable,
  ScrollView,
  Switch,
  useWindowDimensions,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import { BottomSheetModal } from "@/components/bottom-sheet-modal"
import { Button } from "@/components/button"
import { Divider } from "@/components/divider"
import { AppText } from "@/components/text"
import { dateToISO, formatShortDate, parseISODate } from "@/lib/date"
import {
  type ExpenseSearchFilters,
  hasExpenseFilters,
  isKind,
} from "@/lib/expense-search"
import { useTheme } from "@/theme/use-theme"

export type ExpenseFilterChoice = {
  id: string
  label: string
}

export type ExpenseFilterChoices = {
  categories: readonly ExpenseFilterChoice[]
  groups: readonly ExpenseFilterChoice[]
  people: readonly ExpenseFilterChoice[]
}

type PickerKind = "category" | "group" | "kind" | "person"
type DateField = "dateFrom" | "dateTo"

const KIND_OPTIONS: readonly ExpenseFilterChoice[] = [
  { id: "", label: "Everything" },
  { id: "expense", label: "Expenses" },
  { id: "payment", label: "Payments" },
  { id: "conversion", label: "Conversions" },
]

const PICKER_TITLES: Record<PickerKind, string> = {
  category: "Category",
  group: "Group",
  kind: "Kind",
  person: "Person",
}

const optionsFor = (
  kind: PickerKind,
  choices: ExpenseFilterChoices
): readonly ExpenseFilterChoice[] => {
  switch (kind) {
    case "category":
      return [{ id: "", label: "Every category" }, ...choices.categories]
    case "group":
      return [{ id: "", label: "All groups" }, ...choices.groups]
    case "kind":
      return KIND_OPTIONS
    case "person":
      return [{ id: "", label: "Anyone" }, ...choices.people]
  }
}

const selectedId = (
  kind: PickerKind,
  filters: ExpenseSearchFilters
): string => {
  switch (kind) {
    case "category":
      return filters.category
    case "group":
      return filters.groupId
    case "kind":
      return filters.kind
    case "person":
      return filters.personId
  }
}

const labelFor = (
  choices: readonly ExpenseFilterChoice[],
  id: string,
  fallback: string
): string => choices.find((choice) => choice.id === id)?.label ?? fallback

function FilterRow({
  label,
  onPress,
  value,
}: {
  label: string
  onPress: () => void
  value: string
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessible
      accessibilityLabel={`${label}: ${value}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        alignItems: "center",
        borderBottomColor: colors.border,
        borderBottomWidth: 1,
        flexDirection: "row",
        gap: 12,
        minHeight: 52,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <AppText style={{ flex: 1 }} variant="small">
        {label}
      </AppText>
      <AppText
        numberOfLines={1}
        style={{ maxWidth: "58%" }}
        tone="muted"
        variant="small"
      >
        {value}
      </AppText>
      <Ionicons color={colors.muted} name="chevron-forward" size={16} />
    </Pressable>
  )
}

export function ExpenseFilterSheet({
  choices,
  filters,
  initialPicker,
  onChange,
  onClose,
  visible,
}: {
  choices: ExpenseFilterChoices
  filters: ExpenseSearchFilters
  initialPicker?: PickerKind
  onChange: (next: ExpenseSearchFilters) => void
  onClose: () => void
  visible: boolean
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const [picker, setPicker] = useState<PickerKind | null>(null)
  const [dateField, setDateField] = useState<DateField | null>(null)
  const [pendingDate, setPendingDate] = useState<Date | null>(null)

  useEffect(() => {
    if (!visible) {
      return
    }
    setPicker(initialPicker ?? null)
    setDateField(null)
    setPendingDate(null)
  }, [visible, initialPicker])

  const dateError = expenseSearchDateError({
    ...filters,
    ...(dateField !== null && pendingDate !== null
      ? { [dateField]: dateToISO(pendingDate) }
      : {}),
  })

  const update = (patch: Partial<ExpenseSearchFilters>) =>
    onChange({ ...filters, ...patch })

  const commitDate = (field: DateField, value: string): boolean => {
    const next = { ...filters, [field]: value }
    const error = expenseSearchDateError(next)
    if (error) {
      return false
    }
    onChange(next)
    return true
  }

  const close = () => {
    if (dateField !== null && pendingDate !== null) {
      // A valid iOS picker edit is still committed when closing the sheet.
      // An invalid pending edit is discarded so Done and the backdrop can close.
      commitDate(dateField, dateToISO(pendingDate))
    }
    onClose()
  }

  const openDate = (field: DateField) => {
    const current = field === "dateFrom" ? filters.dateFrom : filters.dateTo
    setPendingDate(parseISODate(current) ?? new Date())
    setDateField(field)
  }

  const applyChoice = (kind: PickerKind, id: string) => {
    switch (kind) {
      case "category":
        update({ category: id })
        break
      case "group":
        update({ groupId: id })
        break
      case "kind":
        update({ kind: isKind(id) ? id : "" })
        break
      case "person":
        update({ personId: id })
        break
    }
    setPicker(null)
  }

  const onDateChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (dateField === null) {
      return
    }
    if (Platform.OS === "android") {
      if (event.type === "set" && selected) {
        // Android applies a date as soon as the native dialog closes. Keep an
        // invalid range in filters so the sheet can explain it and block results,
        // matching web; the person can then correct or clear it.
        onChange({ ...filters, [dateField]: dateToISO(selected) })
      }
      setDateField(null)
      setPendingDate(null)
      return
    }
    if (selected) {
      setPendingDate(selected)
    }
  }

  const title =
    picker !== null
      ? PICKER_TITLES[picker]
      : dateField === "dateFrom"
        ? "From date"
        : dateField === "dateTo"
          ? "To date"
          : "Filters"

  return (
    <BottomSheetModal
      backdropLabel="Close filters"
      onClose={close}
      statusBarTranslucent
      visible={visible}
    >
      <View
        style={{
          backgroundColor: colors.page,
          borderTopLeftRadius: 20,
          borderTopRightRadius: 20,
          maxHeight: height * 0.88,
          paddingBottom: 20 + insets.bottom,
        }}
      >
        <View
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 12,
            paddingHorizontal: 20,
            paddingVertical: 14,
          }}
        >
          {picker !== null || dateField !== null ? (
            <Pressable
              accessible
              accessibilityLabel="Back"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => {
                setPicker(null)
                setDateField(null)
                setPendingDate(null)
              }}
              style={({ pressed }) => ({
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Ionicons color={colors.ink} name="chevron-back" size={22} />
            </Pressable>
          ) : null}
          <AppText style={{ flex: 1 }} variant="heading">
            {title}
          </AppText>
          <Pressable
            accessible
            accessibilityLabel="Done"
            accessibilityRole="button"
            hitSlop={8}
            onPress={close}
            style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
          >
            <AppText tone="accent" variant="heading">
              Done
            </AppText>
          </Pressable>
        </View>
        <Divider />

        <ScrollView
          contentContainerStyle={{
            paddingBottom: 8,
            paddingHorizontal: 20,
            paddingTop: 4,
          }}
          keyboardShouldPersistTaps="handled"
          style={{ flexShrink: 1 }}
        >
          {picker !== null ? (
            optionsFor(picker, choices).map((option) => {
              const selected = selectedId(picker, filters) === option.id
              return (
                <Pressable
                  accessible
                  accessibilityLabel={option.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  key={option.id === "" ? "all" : option.id}
                  onPress={() => applyChoice(picker, option.id)}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    borderBottomColor: colors.border,
                    borderBottomWidth: 1,
                    flexDirection: "row",
                    gap: 12,
                    minHeight: 52,
                    opacity: pressed ? 0.6 : 1,
                  })}
                >
                  <AppText style={{ flex: 1 }} variant="small">
                    {option.label}
                  </AppText>
                  {selected ? (
                    <Ionicons
                      color={colors.accent}
                      name="checkmark"
                      size={20}
                    />
                  ) : null}
                </Pressable>
              )
            })
          ) : dateField !== null ? (
            <View style={{ gap: 14, paddingTop: 10 }}>
              <DateTimePicker
                display={Platform.OS === "ios" ? "spinner" : "default"}
                mode="date"
                onChange={onDateChange}
                value={pendingDate ?? new Date()}
              />
              {dateError ? (
                <AppText
                  accessibilityLiveRegion="polite"
                  tone="owe"
                  variant="small"
                >
                  {dateError}
                </AppText>
              ) : null}
              {Platform.OS === "ios" ? (
                <Button
                  label="Done"
                  onPress={() => {
                    if (
                      pendingDate !== null &&
                      !commitDate(dateField, dateToISO(pendingDate))
                    ) {
                      return
                    }
                    setDateField(null)
                    setPendingDate(null)
                  }}
                />
              ) : null}
              <Button
                label="Clear date"
                onPress={() => {
                  commitDate(dateField, "")
                  setDateField(null)
                  setPendingDate(null)
                }}
                variant="ghost"
              />
            </View>
          ) : (
            <View>
              <FilterRow
                label="Group"
                onPress={() => setPicker("group")}
                value={labelFor(choices.groups, filters.groupId, "All groups")}
              />
              <FilterRow
                label="Person"
                onPress={() => setPicker("person")}
                value={labelFor(choices.people, filters.personId, "Anyone")}
              />
              <FilterRow
                label="Category"
                onPress={() => setPicker("category")}
                value={labelFor(
                  choices.categories,
                  filters.category,
                  "Every category"
                )}
              />
              <FilterRow
                label="Kind"
                onPress={() => setPicker("kind")}
                value={
                  KIND_OPTIONS.find((option) => option.id === filters.kind)
                    ?.label ?? "Everything"
                }
              />
              <FilterRow
                label="From"
                onPress={() => openDate("dateFrom")}
                value={
                  filters.dateFrom === ""
                    ? "Any date"
                    : formatShortDate(filters.dateFrom)
                }
              />
              <FilterRow
                label="To"
                onPress={() => openDate("dateTo")}
                value={
                  filters.dateTo === ""
                    ? "Any date"
                    : formatShortDate(filters.dateTo)
                }
              />
              {dateError ? (
                <AppText
                  accessibilityLiveRegion="polite"
                  style={{ paddingTop: 8 }}
                  tone="owe"
                  variant="small"
                >
                  {dateError}
                </AppText>
              ) : null}
              <View
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 12,
                  minHeight: 56,
                }}
              >
                <AppText style={{ flex: 1 }} variant="small">
                  Include deleted
                </AppText>
                <Switch
                  accessibilityLabel="Include deleted"
                  onValueChange={(value) => update({ includeDeleted: value })}
                  thumbColor={colors.card}
                  trackColor={{
                    false: colors.cardAlt,
                    true: colors.accent,
                  }}
                  value={filters.includeDeleted}
                />
              </View>
              <Button
                disabled={!hasExpenseFilters({ ...filters, q: "" })}
                label={expenseSearchClearFiltersLabel}
                onPress={() => onChange(clearExpenseSearchFilters(filters))}
                style={{ marginTop: 10 }}
                variant="ghost"
              />
            </View>
          )}
        </ScrollView>
      </View>
    </BottomSheetModal>
  )
}

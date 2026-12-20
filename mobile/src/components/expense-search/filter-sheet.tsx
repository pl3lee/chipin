import {
  type ExpenseSearchFilters,
  expenseSearchClearFiltersLabel,
  expenseSearchDateError,
  expenseSearchHasFilters,
  isExpenseKind,
} from "@chipin/core/expense-search"
import { Ionicons } from "@expo/vector-icons"
import type { DateTimePickerEvent } from "@react-native-community/datetimepicker"
import DateTimePicker from "@react-native-community/datetimepicker"
import type { ComponentProps, ComponentRef, Ref } from "react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  useWindowDimensions,
  View,
} from "react-native"
import { useSafeAreaInsets } from "react-native-safe-area-context"

import {
  BottomSheetModal,
  useSheetModalShown,
} from "@/components/bottom-sheet-modal"
import { Button } from "@/components/button"
import { Divider } from "@/components/divider"
import { AppText } from "@/components/text"
import { dateToISO, formatShortDate, parseISODate } from "@/lib/date"
import type { ExpenseSearchDateField } from "@/lib/expense-search"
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
type NonDateFilters = Omit<ExpenseSearchFilters, ExpenseSearchDateField | "q">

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
  error,
  label,
  onPress,
  rowRef,
  value,
}: {
  error?: string
  label: string
  onPress: () => void
  rowRef?: Ref<ComponentRef<typeof Pressable>>
  value: string
}) {
  const { colors } = useTheme()

  return (
    <Pressable
      accessible
      accessibilityHint={error}
      accessibilityLabel={`${label}: ${value}`}
      accessibilityRole="button"
      onPress={onPress}
      ref={rowRef}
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

function SheetDatePicker(props: ComponentProps<typeof DateTimePicker>) {
  const shown = useSheetModalShown()
  const request = useMemo(() => (shown ? { active: false } : null), [shown])

  useLayoutEffect(() => {
    if (!request) {
      return
    }
    request.active = true
    return () => {
      request.active = false
    }
  }, [request])

  if (Platform.OS !== "android") {
    return <DateTimePicker {...props} />
  }
  if (!request) {
    return null
  }
  return (
    <DateTimePicker
      {...props}
      onChange={(event, date) => {
        if (request.active) {
          props.onChange?.(event, date)
        }
      }}
    />
  )
}

export function ExpenseFilterSheet({
  choices,
  filters,
  initialDateField,
  initialPicker,
  onChange,
  onClear,
  onDateChange: onDateCommit,
  onClose,
  visible,
}: {
  choices: ExpenseFilterChoices
  filters: ExpenseSearchFilters
  initialDateField?: { field: ExpenseSearchDateField; value: string }
  initialPicker?: PickerKind
  onChange: (patch: Partial<NonDateFilters>) => void
  onClear: () => void
  onDateChange: (field: ExpenseSearchDateField, value: string) => void
  onClose: () => void
  visible: boolean
}) {
  const { colors } = useTheme()
  const insets = useSafeAreaInsets()
  const { height } = useWindowDimensions()
  const [picker, setPicker] = useState<PickerKind | null>(null)
  const [dateField, setDateField] = useState<ExpenseSearchDateField | null>(
    null
  )
  const [pendingDate, setPendingDate] = useState<Date | null>(null)
  const focusInvalidDate = useRef(false)
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null)
  const filterRowsRef = useRef<ComponentRef<typeof View>>(null)
  const toDateRef = useRef<ComponentRef<typeof Pressable>>(null)

  const [entry, setEntry] = useState<{
    visible: boolean
    initialDateField: typeof initialDateField
    initialPicker: typeof initialPicker
  }>({ visible: false, initialDateField: undefined, initialPicker: undefined })
  if (
    entry.visible !== visible ||
    entry.initialPicker !== initialPicker ||
    entry.initialDateField !== initialDateField
  ) {
    setEntry({ visible, initialDateField, initialPicker })
    if (visible) {
      setPicker(initialPicker ?? null)
      setDateField(initialDateField?.field ?? null)
      setPendingDate(
        initialDateField
          ? (parseISODate(initialDateField.value) ?? new Date())
          : null
      )
    }
  }

  useEffect(() => {
    if (!visible) {
      focusInvalidDate.current = false
    }
  }, [visible])

  const dateError = expenseSearchDateError({
    ...filters,
    ...(dateField !== null && pendingDate !== null
      ? { [dateField]: dateToISO(pendingDate) }
      : {}),
  })

  useEffect(() => {
    if (!visible || picker !== null || dateField !== null || !dateError) {
      return
    }
    const scroll = scrollRef.current
    const rows = filterRowsRef.current
    const row = toDateRef.current
    if (!focusInvalidDate.current || !scroll || !rows || !row) {
      return
    }
    focusInvalidDate.current = false
    let active = true
    let frame: number | undefined
    row.measureLayout(
      rows,
      (_x, y) => {
        if (!active) {
          return
        }
        scroll.scrollTo({ animated: false, y: Math.max(0, y - 12) })
        frame = requestAnimationFrame(() => {
          if (toDateRef.current === row) {
            AccessibilityInfo.sendAccessibilityEvent(row, "focus")
          }
        })
      },
      () => {
        if (active) {
          AccessibilityInfo.announceForAccessibility(dateError)
        }
      }
    )
    return () => {
      active = false
      if (frame !== undefined) {
        cancelAnimationFrame(frame)
      }
    }
  }, [dateError, dateField, picker, visible])

  const finishDate = (field: ExpenseSearchDateField, value: string) => {
    focusInvalidDate.current =
      expenseSearchDateError({ ...filters, [field]: value }) !== null
    onDateCommit(field, value)
    setDateField(null)
    setPendingDate(null)
  }

  const close = () => {
    if (dateField !== null && pendingDate !== null) {
      const value = dateToISO(pendingDate)
      const error = expenseSearchDateError({ ...filters, [dateField]: value })
      if (error) {
        AccessibilityInfo.announceForAccessibility(error)
      }
      onDateCommit(dateField, value)
    }
    onClose()
  }

  const openDate = (field: ExpenseSearchDateField) => {
    const current = field === "dateFrom" ? filters.dateFrom : filters.dateTo
    setPendingDate(parseISODate(current) ?? new Date())
    setDateField(field)
  }

  const handleBack = () => {
    if (picker !== null || dateField !== null) {
      setPicker(null)
      setDateField(null)
      setPendingDate(null)
      return
    }
    close()
  }

  const applyChoice = (kind: PickerKind, id: string) => {
    switch (kind) {
      case "category":
        onChange({ category: id })
        break
      case "group":
        onChange({ groupId: id })
        break
      case "kind":
        onChange({ kind: isExpenseKind(id) ? id : "" })
        break
      case "person":
        onChange({ personId: id })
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
        finishDate(dateField, dateToISO(selected))
      } else {
        setDateField(null)
        setPendingDate(null)
      }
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
      onClose={handleBack}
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
              onPress={() => {
                setPicker(null)
                setDateField(null)
                setPendingDate(null)
              }}
              style={({ pressed }) => ({
                alignItems: "center",
                height: 44,
                justifyContent: "center",
                opacity: pressed ? 0.6 : 1,
                width: 44,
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
            accessibilityLabel="Close"
            accessibilityRole="button"
            onPress={close}
            style={({ pressed }) => ({
              alignItems: "center",
              height: 44,
              justifyContent: "center",
              opacity: pressed ? 0.6 : 1,
              width: 44,
            })}
          >
            <Ionicons color={colors.muted} name="close" size={24} />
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
          ref={scrollRef}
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
              <SheetDatePicker
                key={dateField}
                display={Platform.OS === "ios" ? "spinner" : "default"}
                mode="date"
                onChange={onDateChange}
                value={pendingDate ?? new Date()}
              />
              {dateError ? (
                <AppText tone="owe" variant="small">
                  {dateError}
                </AppText>
              ) : null}
              {Platform.OS === "ios" ? (
                <Button
                  label="Done"
                  onPress={() => {
                    if (pendingDate !== null) {
                      finishDate(dateField, dateToISO(pendingDate))
                    }
                  }}
                />
              ) : null}
              <Button
                label="Clear date"
                onPress={() => finishDate(dateField, "")}
                variant="ghost"
              />
            </View>
          ) : (
            <View collapsable={false} ref={filterRowsRef}>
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
                error={dateError ?? undefined}
                label="To"
                onPress={() => openDate("dateTo")}
                rowRef={toDateRef}
                value={
                  filters.dateTo === ""
                    ? "Any date"
                    : formatShortDate(filters.dateTo)
                }
              />
              {dateError ? (
                <AppText style={{ paddingTop: 8 }} tone="owe" variant="small">
                  {dateError}
                </AppText>
              ) : null}
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: filters.includeDeleted }}
                onPress={() =>
                  onChange({ includeDeleted: !filters.includeDeleted })
                }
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
                  accessible={false}
                  importantForAccessibility="no"
                  pointerEvents="none"
                  thumbColor={colors.card}
                  trackColor={{
                    false: colors.cardAlt,
                    true: colors.accent,
                  }}
                  value={filters.includeDeleted}
                />
              </Pressable>
              <Button
                disabled={!expenseSearchHasFilters(filters)}
                label={expenseSearchClearFiltersLabel}
                onPress={onClear}
                style={{ marginTop: 10 }}
                variant={
                  expenseSearchHasFilters(filters) ? "secondary" : "ghost"
                }
              />
            </View>
          )}
        </ScrollView>
      </View>
    </BottomSheetModal>
  )
}

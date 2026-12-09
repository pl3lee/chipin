import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useReducer, useState } from "react"
import {
  Alert,
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ViewStyle,
} from "react-native"
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context"

import { Button } from "@/components/button"
import { Chip } from "@/components/chip"
import { ErrorNotice } from "@/components/error-notice"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { contentColumn } from "@/components/screen"
import { SectionLabel } from "@/components/section-label"
import { AppText } from "@/components/text"
import {
  postV1ExpensesPreview,
  useDeleteV1ExpensesByExpenseIdReceipt,
  usePostV1Expenses,
  usePostV1Friends,
  usePostV1GroupsByGroupIdItemizedDrafts,
  usePutV1ExpensesByExpenseId,
} from "@/generated/api/client"
import type { PreviewShareBody } from "@/generated/api/model"
import { evaluateAmountExpression } from "@/lib/amount-expression"
import { successData } from "@/lib/api-response"
import { guessCategory } from "@/lib/category-guess"
import { todayISO } from "@/lib/date"
import {
  buildExpenseInput,
  buildItemizedDraftInput,
  type EditorReceipt,
  type ExpenseEditorMode,
  type ExpenseEditorState,
  editorTotalMinor,
  expenseEditorReducer,
  type FieldError,
  groupDefaultSplit,
  itemTotalMinor,
  liveMembers,
  nextExpenseState,
  REPEAT_LABELS,
  REPEAT_OPTIONS,
  validateExpenseEditor,
} from "@/lib/expense-editor-state"
import { fromMinor } from "@/lib/money"
import { displayName } from "@/lib/person"
import { rateHintTarget } from "@/lib/rate-hint"
import { radii, type ThemeColors } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import { AmountField } from "./amount-field"
import { CategoryPicker, type EditorCategory } from "./category-picker"
import { DateRow } from "./date-row"
import { errorField, errorMessage } from "./editor-errors"
import { ExpenseEditorSkeleton } from "./expense-editor-skeleton"
import { PaidByPanel } from "./paid-by-panel"
import { ReceiptField } from "./receipt-field"
import { uploadReceiptFile } from "./receipt-upload"
import { SentenceSummary } from "./sentence-summary"
import { SplitPanel } from "./split-panel"
import {
  type EditorPerson,
  toEditorPerson,
  useEditorDirectory,
} from "./use-editor-data"
import { useRateHint } from "./use-rate-hint"
import { WithPicker } from "./with-picker"

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024

export const EDITOR_HEADER_FRAME = {
  paddingHorizontal: 20,
  paddingVertical: 8,
} as const
export const EDITOR_CONTENT_FRAME = {
  gap: 20,
  paddingHorizontal: 20,
  paddingTop: 4,
} as const
export const DESCRIPTION_FIELD_HEIGHT = 48

export const editorFooterFrame = (colors: ThemeColors): ViewStyle => ({
  alignItems: "center",
  backgroundColor: colors.page,
  borderTopColor: colors.border,
  borderTopWidth: 1,
  flexDirection: "row",
  gap: 10,
  left: 0,
  paddingHorizontal: 20,
  paddingTop: 12,
  position: "absolute",
  right: 0,
})

export const editorTitle = (mode: ExpenseEditorMode) =>
  mode === "edit"
    ? "Edit expense"
    : mode === "duplicate"
      ? "Duplicate expense"
      : "Add expense"

export function ExpenseEditorForm({
  categories,
  initialState,
  me,
  onClose,
  seedPeople = [],
}: {
  categories: readonly EditorCategory[]
  initialState: ExpenseEditorState
  me: EditorPerson
  onClose: () => void
  seedPeople?: EditorPerson[]
}) {
  const { colors, fonts } = useTheme()
  const insets = useSafeAreaInsets()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef } =
    useScrollToFocused(keyboardHeight)
  const queryClient = useQueryClient()
  const [state, dispatch] = useReducer(expenseEditorReducer, initialState)
  const [letPeopleClaim, setLetPeopleClaim] = useState(false)
  const canCreateDraft =
    Boolean(state.groupId) &&
    !state.expenseId &&
    state.splitMethod === "itemized"
  const draftMode = canCreateDraft && letPeopleClaim
  const [withQuery, setWithQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [extraPeople, setExtraPeople] = useState<EditorPerson[]>(seedPeople)
  const [saveError, setSaveError] = useState<FieldError | null>(null)
  const [saving, setSaving] = useState(false)
  const [footerHeight, setFooterHeight] = useState(0)
  const [previewShares, setPreviewShares] = useState<PreviewShareBody[] | null>(
    null
  )
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [moreOpen, setMoreOpen] = useState(
    initialState.notes.trim() !== "" ||
      initialState.receiptUrl !== null ||
      initialState.receipt !== null ||
      initialState.repeat !== "none"
  )
  const today = todayISO()

  const directoryQuery = useEditorDirectory(debouncedQuery)
  const directory = useMemo(() => {
    const map: Record<string, EditorPerson> = { ...directoryQuery.directory }
    for (const person of extraPeople) {
      map[person.id] = person
    }
    return map
  }, [directoryQuery.directory, extraPeople])

  const activeGroup =
    directoryQuery.groups.find((group) => group.id === state.groupId) ?? null
  const peoplePool = activeGroup
    ? activeGroup.members
        .filter(
          (member) => !member.isDeleted || state.peopleIds.includes(member.id)
        )
        .map((member) => ({
          email: member.email,
          id: member.id,
          isDeleted: member.isDeleted,
          isPlaceholder: member.isPlaceholder,
          name: member.name,
        }))
    : directoryQuery.people
  const defaultSplitGroup = activeGroup
    ? (directoryQuery.groups.find(
        (group) =>
          group.id === activeGroup.id &&
          group.members.some((member) => member.weight !== null)
      ) ?? null)
    : null

  const createExpense = usePostV1Expenses()
  const createDraft = usePostV1GroupsByGroupIdItemizedDrafts()
  const updateExpense = usePutV1ExpensesByExpenseId()
  const deleteReceipt = useDeleteV1ExpensesByExpenseIdReceipt()
  const createFriend = usePostV1Friends()

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(withQuery), 180)
    return () => clearTimeout(timer)
  }, [withQuery])

  const amountResult = evaluateAmountExpression(state.amount, state.currency)
  const targetCurrency = rateHintTarget({
    groupCurrency: activeGroup?.currency ?? null,
    hasGroup: state.groupId !== null,
    myCurrency: directoryQuery.myCurrency,
  })
  const rateHint = useRateHint({
    amountMinor:
      amountResult.ok && state.splitMethod !== "itemized"
        ? amountResult.amountMinor
        : null,
    currency: state.currency,
    targetCurrency,
  })

  const applyRateHint = () => {
    if (!rateHint) {
      return
    }
    dispatch({ type: "setCurrency", currency: rateHint.targetCurrency })
    dispatch({
      type: "setAmount",
      value: fromMinor(rateHint.convertedMinor, rateHint.targetCurrency),
    })
  }

  const total = editorTotalMinor(state)
  const canPreview =
    !draftMode &&
    state.description.trim() !== "" &&
    state.peopleIds.length > 0 &&
    total !== null &&
    !(state.splitMethod === "itemized" && state.items.length === 0)

  useEffect(() => {
    let cancelled = false
    if (!canPreview) {
      setPreviewShares(null)
      setPreviewError(null)
      return
    }

    const timer = setTimeout(() => {
      void (async () => {
        try {
          const response = await postV1ExpensesPreview(buildExpenseInput(state))
          const body = successData(response.data)
          if (body && !cancelled) {
            setPreviewShares(body.shares ?? [])
            setPreviewError(null)
          }
        } catch (error) {
          if (!cancelled) {
            setPreviewShares(null)
            setPreviewError(errorMessage(error))
          }
        }
      })()
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [canPreview, state])

  const previewByPerson = useMemo(() => {
    if (!previewShares) {
      return null
    }
    const map: Record<string, number> = {}
    for (const share of previewShares) {
      map[share.person_id] = share.owed_minor
    }
    return map
  }, [previewShares])

  const payerNames = state.multiplePayers
    ? state.peopleIds
        .filter(
          (personId) =>
            (state.payers.find((payer) => payer.personId === personId)
              ?.amount ?? "") !== ""
        )
        .map((personId) =>
          personId === me.id
            ? "you"
            : displayName(directory[personId], me.id, "someone")
        )
    : [
        state.payers[0]?.personId === me.id
          ? "you"
          : displayName(
              directory[state.payers[0]?.personId ?? ""],
              me.id,
              "someone"
            ),
      ]

  const errorFor = (field: FieldError["field"]) =>
    saveError?.field === field ? saveError.message : null

  const close = () => {
    if (state.dirty) {
      Alert.alert("Discard this expense?", "Your changes will be lost.", [
        { style: "cancel", text: "Keep editing" },
        { onPress: onClose, style: "destructive", text: "Discard" },
      ])
      return
    }
    onClose()
  }

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        close()
        return true
      }
    )
    return () => subscription.remove()
  })

  const addPerson = async (name: string) => {
    try {
      const response = await createFriend.mutateAsync({ data: { name } })
      const created = successData(response.data)
      if (!created) {
        Alert.alert("Could not add that person", "Try again in a moment.")
        return
      }
      const person = toEditorPerson(created)
      setExtraPeople((current) => [...current, person])
      dispatch({
        type: "setPeople",
        personIds: [...state.peopleIds, person.id],
      })
      setWithQuery("")
      void queryClient.invalidateQueries()
    } catch (error) {
      Alert.alert("Could not add that person", errorMessage(error))
    }
  }

  const acceptReceipt = (receipt: EditorReceipt) => {
    if (receipt.sizeBytes !== null && receipt.sizeBytes > MAX_RECEIPT_BYTES) {
      Alert.alert("Receipt too large", "That receipt is larger than 10 MB.")
      return
    }
    dispatch({ type: "setReceipt", receipt })
  }

  const removeReceipt = () => {
    if (state.receipt) {
      dispatch({ type: "setReceipt", receipt: null })
      return
    }
    dispatch({ type: "removeReceipt" })
  }

  const save = async (mode: "close" | "another") => {
    if (
      draftMode &&
      (!state.participants.some((person) => person.included) ||
        state.receipt ||
        state.repeat !== "none")
    ) {
      setSaveError({
        field: "general",
        message:
          state.receipt || state.repeat !== "none"
            ? "Remove the receipt or repeat setting before saving the draft. You can attach a receipt after it posts."
            : "Include at least one person in the draft.",
      })
      return
    }
    const localError = validateExpenseEditor(state)
    if (localError) {
      setSaveError(localError)
      return
    }

    setSaveError(null)
    setSaving(true)
    try {
      if (draftMode && state.groupId) {
        await createDraft.mutateAsync({
          data: buildItemizedDraftInput(state),
          groupId: state.groupId,
        })
        void queryClient.invalidateQueries()
        onClose()
        return
      }
      const data = buildExpenseInput(state)
      const response = state.expenseId
        ? await updateExpense.mutateAsync({
            data,
            expenseId: state.expenseId,
          })
        : await createExpense.mutateAsync({ data })
      const saved = successData(response.data)
      if (!saved) {
        throw new Error("ChipIn couldn't save that expense.")
      }

      let receiptNote: string | null = null
      if (state.receipt) {
        try {
          await uploadReceiptFile(saved.id, state.receipt)
        } catch (error) {
          receiptNote =
            "Expense saved, but the receipt didn't upload: " +
            errorMessage(error)
        }
      } else if (state.removeReceipt && state.expenseId) {
        try {
          await deleteReceipt.mutateAsync({ expenseId: saved.id })
        } catch (error) {
          receiptNote =
            "Expense saved, but the receipt wasn't removed: " +
            errorMessage(error)
        }
      }

      void queryClient.invalidateQueries()
      if (receiptNote) {
        Alert.alert("Expense saved", receiptNote)
      }

      if (mode === "another") {
        dispatch({
          type: "load",
          state: nextExpenseState(state, {
            date: today,
            meId: me.id,
            weights: activeGroup
              ? groupDefaultSplit(
                  activeGroup.members.map((member) => ({
                    personId: member.id,
                    weight: member.weight,
                  }))
                ).weights
              : undefined,
          }),
        })
        setSaveError(null)
        setMoreOpen(false)
        setPreviewShares(null)
        setWithQuery("")
      } else {
        onClose()
      }
    } catch (error) {
      setSaveError(errorField(error))
    } finally {
      setSaving(false)
    }
  }

  const effectiveCategory = state.categoryId ?? guessCategory(state.description)

  if (directoryQuery.isLoading) {
    return <ExpenseEditorSkeleton mode={state.mode} onCancel={onClose} />
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <View style={[{ flex: 1 }, contentColumn]}>
        <View style={EDITOR_HEADER_FRAME}>
          <ScreenHeader
            right={
              <HeaderAction
                accessibilityLabel="Cancel"
                label="Cancel"
                onPress={close}
              />
            }
            title={editorTitle(state.mode)}
          />
        </View>

        <View style={{ flex: 1 }}>
          <ScrollView
            contentContainerStyle={[
              EDITOR_CONTENT_FRAME,
              {
                // The Save row floats over the scroll, and the keyboard covers
                // the window, so the content clears both and a focused field
                // can be scrolled to the top of what is left.
                paddingBottom: 32 + footerHeight + keyboardHeight,
              },
            ]}
            keyboardShouldPersistTaps="handled"
            ref={scrollRef}
            style={{ flex: 1 }}
          >
            <WithPicker
              adding={createFriend.isPending}
              directory={directory}
              error={errorFor("with")}
              groupId={state.groupId}
              groups={directoryQuery.groups}
              meId={me.id}
              onAddPerson={(name) => void addPerson(name)}
              onChange={(personIds, groupId) => {
                if (groupId !== state.groupId) {
                  dispatch({
                    currency: groupId
                      ? directoryQuery.groups.find(
                          (group) => group.id === groupId
                        )?.currency
                      : undefined,
                    groupId,
                    memberIds: personIds,
                    type: "setGroup",
                  })
                } else {
                  dispatch({ type: "setPeople", personIds })
                }
              }}
              onQueryChange={setWithQuery}
              onSelectGroup={(group) => {
                const members = liveMembers(group.members)
                const defaults = groupDefaultSplit(
                  members.map((member) => ({
                    personId: member.id,
                    weight: member.weight,
                  }))
                )
                dispatch({
                  currency: group.currency,
                  groupId: group.id,
                  memberIds: members.map((member) => member.id),
                  type: "setGroup",
                  weights: defaults.weights,
                })
                setWithQuery("")
              }}
              people={peoplePool}
              peopleLoading={directoryQuery.peopleLoading}
              personIds={state.peopleIds}
              query={withQuery}
            />

            <View onLayout={remember("description")} style={{ gap: 6 }}>
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              >
                <CategoryPicker
                  categories={categories}
                  onChange={(categoryId) =>
                    dispatch({ type: "setCategory", categoryId })
                  }
                  picked={state.categoryId !== null}
                  value={effectiveCategory}
                />
                <TextInput
                  accessibilityLabel="Description"
                  autoCapitalize="sentences"
                  autoCorrect
                  onChangeText={(value) =>
                    dispatch({ type: "setDescription", value })
                  }
                  onBlur={releaseOnBlur("description")}
                  onFocus={revealOnFocus("description")}
                  placeholder="What was it for?"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.accent}
                  style={[
                    styles.description,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      color: colors.ink,
                      fontFamily: fonts.body,
                    },
                  ]}
                  value={state.description}
                />
              </View>
              {errorFor("description") ? (
                <AppText tone="owe" variant="caption">
                  {errorFor("description")}
                </AppText>
              ) : null}
              {errorFor("category") ? (
                <AppText tone="owe" variant="caption">
                  {errorFor("category")}
                </AppText>
              ) : null}
            </View>

            <View onLayout={remember("amount")}>
              <AmountField
                amount={state.amount}
                currency={state.currency}
                error={errorFor("amount")}
                itemized={state.splitMethod === "itemized"}
                itemizedTotalMinor={itemTotalMinor(state)}
                onAmountChange={(value) =>
                  dispatch({ type: "setAmount", value })
                }
                onBlur={releaseOnBlur("amount")}
                onCurrencyChange={(currency) =>
                  dispatch({ type: "setCurrency", currency })
                }
                onFocus={revealOnFocus("amount")}
                onUseRateHint={applyRateHint}
                rateHint={rateHint}
              />
            </View>

            <View style={{ gap: 10 }}>
              <SentenceSummary
                onTogglePaid={() =>
                  dispatch({
                    panel: state.activePanel === "paid" ? null : "paid",
                    type: "setPanel",
                  })
                }
                onToggleSplit={() =>
                  dispatch({
                    panel: state.activePanel === "split" ? null : "split",
                    type: "setPanel",
                  })
                }
                payerNames={payerNames}
                splitMethod={state.splitMethod}
              />
              {state.activePanel === "paid" ? (
                <PaidByPanel
                  currency={state.currency}
                  directory={directory}
                  dispatch={dispatch}
                  error={errorFor("payer")}
                  meId={me.id}
                  state={state}
                />
              ) : null}
              {state.activePanel === "split" ? (
                <SplitPanel
                  draftMode={draftMode}
                  onDraftModeChange={
                    canCreateDraft ? setLetPeopleClaim : undefined
                  }
                  currency={state.currency}
                  defaultSplitGroup={defaultSplitGroup}
                  directory={directory}
                  dispatch={dispatch}
                  error={previewError ?? errorFor("split")}
                  meId={me.id}
                  pending={
                    canPreview &&
                    previewByPerson === null &&
                    previewError === null
                  }
                  preview={previewByPerson}
                  state={state}
                />
              ) : null}
              {errorFor("payer") && state.activePanel !== "paid" ? (
                <AppText tone="owe" variant="caption">
                  {errorFor("payer")}
                </AppText>
              ) : null}
              {errorFor("split") && state.activePanel !== "split" ? (
                <AppText tone="owe" variant="caption">
                  {errorFor("split")}
                </AppText>
              ) : null}
            </View>

            <View style={{ gap: 10 }}>
              <DateRow
                date={state.date}
                onChange={(date) => dispatch({ type: "setDate", value: date })}
              />
              {errorFor("date") ? (
                <AppText tone="owe" variant="caption">
                  {errorFor("date")}
                </AppText>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: moreOpen }}
                hitSlop={10}
                onPress={() => setMoreOpen((current) => !current)}
                style={({ pressed }) => ({
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 6,
                  minHeight: 24,
                  opacity: pressed ? 0.6 : 1,
                })}
              >
                <AppText tone="accent" variant="small">
                  {moreOpen ? "Less" : "More"}
                </AppText>
                <Ionicons
                  color={colors.accent}
                  name={moreOpen ? "chevron-up" : "chevron-down"}
                  size={16}
                />
              </Pressable>
            </View>

            {moreOpen ? (
              <View onLayout={remember("notes")} style={{ gap: 16 }}>
                <TextInput
                  accessibilityLabel="Notes"
                  multiline
                  onChangeText={(value) =>
                    dispatch({ type: "setNotes", value })
                  }
                  onBlur={releaseOnBlur("notes")}
                  onFocus={revealOnFocus("notes")}
                  placeholder="Notes (optional)"
                  placeholderTextColor={colors.muted}
                  selectionColor={colors.accent}
                  style={[
                    styles.notes,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.border,
                      color: colors.ink,
                      fontFamily: fonts.body,
                    },
                  ]}
                  textAlignVertical="top"
                  value={state.notes}
                />

                <View>
                  <SectionLabel>Repeats</SectionLabel>
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}
                  >
                    {REPEAT_OPTIONS.map((option) => (
                      <Chip
                        key={option}
                        label={REPEAT_LABELS[option]}
                        onPress={() =>
                          dispatch({ type: "setRepeat", repeat: option })
                        }
                        selected={state.repeat === option}
                      />
                    ))}
                  </View>
                </View>

                <ReceiptField
                  onRemove={removeReceipt}
                  onSelect={acceptReceipt}
                  receipt={state.receipt}
                  receiptUrl={state.receiptUrl}
                  removeReceipt={state.removeReceipt}
                />
              </View>
            ) : null}

            {saveError?.field === "general" ? (
              <ErrorNotice message={saveError.message} />
            ) : null}
          </ScrollView>

          {/* Pinned to the keyboard's top edge rather than laid out after the
              scroll, so the bar keeps its full height however tall the form is. */}
          <View
            onLayout={(event) =>
              setFooterHeight(event.nativeEvent.layout.height)
            }
            style={[
              editorFooterFrame(colors),
              {
                bottom: keyboardHeight,
                paddingBottom: keyboardHeight > 0 ? 12 : insets.bottom,
              },
            ]}
          >
            {state.mode === "create" && !draftMode ? (
              <Button
                disabled={saving}
                label="Save & new"
                onPress={() => void save("another")}
                variant="ghost"
              />
            ) : null}
            <Button
              label={draftMode ? "Save draft" : "Save"}
              loading={saving}
              onPress={() => void save("close")}
              style={{ flex: 1 }}
            />
          </View>
        </View>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  description: {
    borderRadius: radii.control,
    borderWidth: 1,
    flex: 1,
    fontSize: 16,
    minHeight: DESCRIPTION_FIELD_HEIGHT,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  notes: {
    borderRadius: radii.control,
    borderWidth: 1,
    fontSize: 16,
    minHeight: 88,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
})

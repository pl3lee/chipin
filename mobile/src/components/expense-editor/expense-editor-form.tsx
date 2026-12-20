import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { guessCategory } from "@chipin/core/category-guess"
import {
  buildExpenseInput,
  canPreview,
  type EditorErrorAnchor,
  type ExpenseEditorAction,
  type ExpenseEditorMode,
  type ExpenseEditorState,
  expenseEditorReducer,
  type FieldError,
  groupRemovalWarning,
  itemTotalMinor,
  liveMembers,
  nextExpenseState,
  REPEAT_LABELS,
  REPEAT_OPTIONS,
  SAVE_AND_ADD_LABEL,
  type SavedExpenseNotice,
  type SavedExpenseUndo,
  savedExpenseText,
  savedExpenseUndo,
  UNDO_CONFLICT_MESSAGE,
  validateExpenseEditorErrors,
} from "@chipin/core/expense-editor"
import { setExpenseHighlight } from "@chipin/core/expense-highlight"
import type { Expense, PreviewShareBody } from "@chipin/core/generated/model"
import { formatMoney, fromMinor } from "@chipin/core/money"
import {
  displayName,
  type EditorPerson,
  toEditorPerson,
} from "@chipin/core/person"
import { rateHintTarget } from "@chipin/core/rate-hint"
import { Ionicons } from "@expo/vector-icons"
import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "expo-router"
import {
  type ComponentRef,
  type Dispatch,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react"
import {
  AccessibilityInfo,
  Alert,
  BackHandler,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { ApiError } from "@/api/api-error"
import { Button } from "@/components/button"
import { Chip } from "@/components/chip"
import { ErrorNotice } from "@/components/error-notice"
import { FormFooter } from "@/components/form-footer"
import { ScreenHeader } from "@/components/header"
import { HeaderAction } from "@/components/header-action"
import { useKeyboardHeight, useScrollToFocused } from "@/components/keyboard"
import { contentColumn } from "@/components/screen"
import { SectionLabel } from "@/components/section-label"
import { AppText } from "@/components/text"
import { useToast } from "@/components/toast"
import {
  deleteV1ExpensesByExpenseId,
  postV1ExpensesPreview,
  putV1ExpensesByExpenseId,
  useDeleteV1ExpensesByExpenseIdReceipt,
  usePostV1Expenses,
  usePostV1Friends,
  usePutV1ExpensesByExpenseId,
} from "@/generated/api/client"
import { successData } from "@/lib/api-response"
import { describeError } from "@/lib/errors"
import { radii } from "@/theme/tokens"
import { useTheme } from "@/theme/use-theme"
import { AmountField } from "./amount-field"
import { CategoryPicker, type EditorCategory } from "./category-picker"
import { DateRow } from "./date-row"
import { errorField } from "./editor-errors"
import { ExpenseEditorSkeleton } from "./expense-editor-skeleton"
import { PaidByPanel } from "./paid-by-panel"
import { type EditorReceipt, ReceiptField } from "./receipt-field"
import { uploadReceiptFile } from "./receipt-upload"
import { SentenceSummary } from "./sentence-summary"
import { SplitPanel } from "./split-panel"
import { useEditorDirectory } from "./use-editor-data"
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

const ERROR_SCROLL_KEYS: Record<EditorErrorAnchor, string> = {
  amount: "amount",
  category: "category-error",
  date: "date",
  description: "description",
  payer: "payer-error",
  repeat: "repeat-error",
  split: "split-error",
  with: "with",
}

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
  onSaved,
  originalDate,
  previousExpense,
  seedPeople = [],
  title,
}: {
  categories: readonly EditorCategory[]
  initialState: ExpenseEditorState<EditorReceipt>
  me: EditorPerson
  onClose: () => void
  onSaved?: (saved: Expense) => void
  originalDate?: string
  previousExpense: Expense | null
  seedPeople?: EditorPerson[]
  title?: string
}) {
  const { colors, fonts } = useTheme()
  const keyboardHeight = useKeyboardHeight()
  const { releaseOnBlur, remember, revealOnFocus, scrollRef, scrollToKey } =
    useScrollToFocused(keyboardHeight)
  const queryClient = useQueryClient()
  const screenTitle = title ?? editorTitle(initialState.mode)
  const [seed] = useState(() => ({ previousExpense, state: initialState }))
  const [state, dispatchRaw] = useReducer(expenseEditorReducer, seed.state)
  const [withQuery, setWithQuery] = useState("")
  const [debouncedQuery, setDebouncedQuery] = useState("")
  const [extraPeople, setExtraPeople] = useState<EditorPerson[]>(seedPeople)
  const saveError = state.submitError
  const [savedNotice, setSavedNotice] = useState<SavedExpenseNotice | null>(
    null
  )
  const toast = useToast()
  const router = useRouter()
  const descriptionRef = useRef<ComponentRef<typeof TextInput> | null>(null)
  const amountRef = useRef<ComponentRef<typeof TextInput> | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const addingPersonRef = useRef(false)
  const stateRef = useRef(state)
  stateRef.current = state
  const mountedRef = useRef(true)
  const [footerHeight, setFooterHeight] = useState(0)
  const [previewResult, setPreviewResult] = useState<{
    key: string
    expenseId: string | null
    shares?: PreviewShareBody[]
    error?: string
  } | null>(null)
  const [errorScroll, setErrorScroll] = useState<{ key: string } | null>(null)
  const [moreOpen, setMoreOpen] = useState(
    initialState.notes.trim() !== "" ||
      initialState.receiptUrl !== null ||
      initialState.receipt !== null ||
      initialState.repeat !== "none"
  )

  // The draft and every panel control are frozen while a save runs, so what was
  // submitted is what lands; a refused save thaws them and keeps its field error.
  const dispatch: Dispatch<ExpenseEditorAction<EditorReceipt>> = (action) => {
    if (saving) {
      return
    }
    dispatchRaw(action)
  }

  useEffect(() => {
    mountedRef.current = true

    return () => {
      mountedRef.current = false
    }
  }, [])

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
    AccessibilityInfo.announceForAccessibility(
      `Amount changed to ${formatMoney(rateHint.convertedMinor, rateHint.targetCurrency)} in ${rateHint.targetCurrency}.`
    )
  }

  const previewable = canPreview(state)
  const previewKey = JSON.stringify(buildExpenseInput(state))
  const editingExpenseId = state.expenseId
  const matchingPreview =
    previewable &&
    previewResult?.key === previewKey &&
    previewResult.expenseId === editingExpenseId
      ? previewResult
      : null
  const previewShares = matchingPreview?.shares
  const previewError = matchingPreview?.error ?? null

  useEffect(() => {
    if (!previewable) {
      return
    }

    let cancelled = false
    const identity = { key: previewKey, expenseId: editingExpenseId }
    const timer = setTimeout(async () => {
      try {
        const response = await postV1ExpensesPreview(
          JSON.parse(previewKey) as ReturnType<typeof buildExpenseInput>,
          editingExpenseId ? { expense_id: editingExpenseId } : undefined
        )
        const body = successData(response.data)
        if (!cancelled) {
          setPreviewResult({
            ...identity,
            ...(body
              ? { shares: body.shares ?? [] }
              : { error: "Couldn't preview this split." }),
          })
        }
      } catch (error) {
        if (!cancelled) {
          setPreviewResult({ ...identity, error: describeError(error) })
        }
      }
    }, 150)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [previewable, previewKey, editingExpenseId])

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

  const localErrors = useMemo(() => validateExpenseEditorErrors(state), [state])
  const allocationErrors = localErrors.filter(
    (error) => error.field === "payer" || error.field === "split"
  )
  const allocationAnnouncement = allocationErrors
    .map((error) => error.message)
    .join(" ")
  useEffect(() => {
    if (Platform.OS !== "ios" || !allocationAnnouncement || saving) {
      return
    }
    const timer = setTimeout(() => {
      AccessibilityInfo.announceForAccessibilityWithOptions(
        allocationAnnouncement,
        { queue: true }
      )
    }, 500)
    return () => clearTimeout(timer)
  }, [allocationAnnouncement, saving])

  const allocationBlocked = allocationErrors.length > 0
  const fieldErrors = useMemo(() => {
    if (saveError === null) {
      return []
    }
    if (saveError.field === "general") {
      return [saveError]
    }
    const otherErrors = localErrors.filter(
      (error) => error.field !== "payer" && error.field !== "split"
    )
    return localErrors.some((error) => error.field === saveError.field)
      ? otherErrors
      : [saveError, ...otherErrors]
  }, [saveError, localErrors])

  const errorFor = (field: FieldError["field"]) =>
    fieldErrors.find((error) => error.field === field)?.message ?? null

  // The preview's refusal is guidance until submitting shows the same sentence
  // at its own control; saying it twice on one screen is a duplicate.
  const shownPreviewError =
    allocationBlocked || previewError === saveError?.message
      ? null
      : previewError

  const revealedRef = useRef<FieldError | null>(null)

  // The error's owner is opened first when it is collapsed, so the measured
  // scroll runs against the render that holds the message. It is spent for this
  // error, and a draft change clears the error, which cancels a reveal that has
  // not run yet.
  useEffect(() => {
    if (saveError === null) {
      revealedRef.current = null
      setErrorScroll(null)
      return
    }
    if (revealedRef.current === saveError) {
      return
    }
    if (saveError.field === "general") {
      revealedRef.current = saveError
      scrollRef.current?.scrollTo({ animated: true, y: 0 })
      AccessibilityInfo.announceForAccessibility(saveError.message)
      return
    }
    const anchor: EditorErrorAnchor = saveError.field
    if (anchor === "repeat" && !moreOpen) {
      setMoreOpen(true)
      return
    }
    const panel =
      anchor === "payer" ? "paid" : anchor === "split" ? "split" : null
    if (panel !== null && state.activePanel !== panel) {
      dispatchRaw({ type: "setPanel", panel })
      return
    }
    revealedRef.current = saveError
    if (anchor === "description") {
      descriptionRef.current?.focus()
    }
    if (anchor === "amount") {
      amountRef.current?.focus()
    }
    AccessibilityInfo.announceForAccessibility(saveError.message)
    setErrorScroll({ key: ERROR_SCROLL_KEYS[anchor] })
  }, [saveError, state.activePanel, moreOpen, scrollRef])

  useEffect(() => {
    if (errorScroll === null) {
      return
    }
    // The error region reports its offset only once the panel it sits in has
    // laid out, so the scroll is tried on the next frame and again after that
    // layout has settled.
    const frame = requestAnimationFrame(() => scrollToKey(errorScroll.key))
    const timer = setTimeout(() => scrollToKey(errorScroll.key), 120)
    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
    }
  }, [errorScroll, scrollToKey])

  const fieldErrorText = (message: string) => (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 6 }}>
      <Ionicons color={colors.owe} name="alert-circle" size={14} />
      <AppText tone="owe" variant="caption">
        {message}
      </AppText>
    </View>
  )

  // Closing during a save closes the editor and nothing else: the request keeps
  // running and its toast still confirms the expense.
  const close = () => {
    if (!saving && state.dirty) {
      Alert.alert(
        "Discard this expense?",
        "Your changes will be lost.",
        [
          { style: "cancel", text: "Keep editing" },
          { onPress: onClose, style: "destructive", text: "Discard" },
        ],
        { cancelable: true }
      )
      return
    }
    onClose()
  }

  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (Keyboard.isVisible()) {
          Keyboard.dismiss()
          return true
        }
        closeRef.current()
        return true
      }
    )
    return () => subscription.remove()
  }, [])

  const addPerson = async (name: string) => {
    addingPersonRef.current = true
    try {
      const response = await createFriend.mutateAsync({ data: { name } })
      const created = successData(response.data)
      if (!created) {
        toast.show({
          message: "Could not add that person. Try again in a moment.",
        })
        return
      }
      const person = toEditorPerson(created)
      setExtraPeople((current) => [...current, person])
      dispatch({
        type: "setPeople",
        personIds: [...stateRef.current.peopleIds, person.id],
      })
      setWithQuery("")
      void queryClient.invalidateQueries()
    } catch (error) {
      toast.show({ message: describeError(error) })
    } finally {
      addingPersonRef.current = false
    }
  }

  const acceptReceipt = (receipt: EditorReceipt) => {
    if (receipt.sizeBytes !== null && receipt.sizeBytes > MAX_RECEIPT_BYTES) {
      toast.show({ message: "That receipt is larger than 10 MB." })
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

  const runUndo = async (
    expenseId: string,
    plan: SavedExpenseUndo
  ): Promise<boolean> => {
    try {
      if (plan.kind === "restore") {
        await putV1ExpensesByExpenseId(expenseId, {
          ...plan.input,
          expected_updated_at: plan.expectedUpdatedAt,
        })
      } else {
        await deleteV1ExpensesByExpenseId(expenseId)
      }
      void queryClient.invalidateQueries()
      toast.show({ message: "Undone." })
      return true
    } catch (caught) {
      toast.show({
        message:
          caught instanceof ApiError && caught.status === 409
            ? UNDO_CONFLICT_MESSAGE
            : describeError(caught),
      })
      return false
    }
  }

  const save = async (mode: "close" | "another"): Promise<void> => {
    if (savingRef.current || addingPersonRef.current) {
      return
    }
    const [localError] = validateExpenseEditorErrors(state)
    if (localError) {
      dispatchRaw({ type: "setSubmitError", error: localError })
      return
    }

    savingRef.current = true
    setSaving(true)
    Keyboard.dismiss()
    const editing = state.expenseId !== null
    try {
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
            describeError(error)
        }
      } else if (state.removeReceipt && state.expenseId) {
        try {
          await deleteReceipt.mutateAsync({ expenseId: saved.id })
        } catch (error) {
          receiptNote =
            "Expense saved, but the receipt wasn't removed: " +
            describeError(error)
        }
      }

      void queryClient.invalidateQueries()
      const notice: SavedExpenseNotice = {
        amountMinor: saved.total_minor,
        currency: saved.currency,
        description: saved.description,
        expenseId: saved.id,
        kind: editing ? "saved" : "added",
      }
      const undoPlan = savedExpenseUndo(
        editing ? seed.previousExpense : null,
        saved
      )
      if (mode === "another" && mountedRef.current) {
        dispatchRaw({
          type: "load",
          state: nextExpenseState(state, {
            date: state.date,
            meId: me.id,
            members: activeGroup ? liveMembers(activeGroup.members) : undefined,
          }),
        })
        setSavedNotice(notice)
        setMoreOpen(false)
        setPreviewResult(null)
        setWithQuery("")
        scrollRef.current?.scrollTo({ animated: false, y: 0 })
      } else {
        setExpenseHighlight({
          expenseId: saved.id,
          kind: editing ? "edit" : "new",
        })
        const duplicate = state.mode === "duplicate"
        const stillHere = mountedRef.current
        if (stillHere && onSaved) {
          onSaved(saved)
        } else if (stillHere) {
          onClose()
        }
        const text = savedExpenseText(
          notice.kind,
          saved.description,
          saved.total_minor,
          saved.currency
        )
        toast.show({
          actions: [
            {
              icon: "arrow-undo",
              label: "Undo",
              onPress: () => void runUndo(saved.id, undoPlan),
            },
            ...(duplicate && stillHere && onSaved
              ? []
              : [
                  {
                    label: "View",
                    onPress: () => router.push(`/expense/${saved.id}`),
                  },
                ]),
          ],
          amount: text.amount,
          amountSuffix: receiptNote ? ` — ${receiptNote}` : undefined,
          message: text.lead,
        })
      }
    } catch (error) {
      const field = errorField(error)
      if (mountedRef.current) {
        dispatchRaw({ type: "setSubmitError", error: field })
      } else {
        toast.show({ message: field.message })
      }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const undoSavedNotice = async () => {
    if (!savedNotice) {
      return
    }
    const undone = await runUndo(savedNotice.expenseId, { kind: "delete" })
    if (undone) {
      setSavedNotice(null)
    }
  }

  const effectiveCategory = state.categoryId ?? guessCategory(state.description)
  const savedNoticeText = savedNotice
    ? savedExpenseText(
        "saved",
        savedNotice.description,
        savedNotice.amountMinor,
        savedNotice.currency
      )
    : null

  if (directoryQuery.isLoading) {
    return (
      <ExpenseEditorSkeleton
        mode={state.mode}
        onCancel={onClose}
        title={screenTitle}
      />
    )
  }

  return (
    <SafeAreaView
      edges={["top", "left", "right"]}
      style={{ backgroundColor: colors.page, flex: 1 }}
    >
      <View style={{ flex: 1, paddingBottom: keyboardHeight }}>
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
              title={screenTitle}
            />
          </View>

          {/* Frozen while a save runs: touches and assistive edits cannot reach
              the draft, so what was submitted is what lands. The header's
              Cancel and the Save row stay usable. */}
          <ScrollView
            accessibilityElementsHidden={saving}
            contentContainerStyle={[
              EDITOR_CONTENT_FRAME,
              { paddingBottom: 32 + footerHeight },
            ]}
            importantForAccessibility={saving ? "no-hide-descendants" : "auto"}
            keyboardShouldPersistTaps="handled"
            pointerEvents={saving ? "none" : "auto"}
            ref={scrollRef}
            scrollEnabled={!saving}
            style={{ flex: 1 }}
          >
            {savedNotice ? (
              <View
                style={{
                  alignItems: "center",
                  backgroundColor: colors.owedSoft,
                  borderRadius: radii.card,
                  flexDirection: "row",
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <Ionicons
                  color={colors.owed}
                  name="checkmark-circle"
                  size={18}
                />
                <AppText style={{ flex: 1 }} variant="small">
                  {savedNoticeText?.lead}
                  <AppText variant="money">{savedNoticeText?.amount}</AppText>
                </AppText>
                <Pressable
                  accessibilityLabel="Undo"
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => void undoSavedNotice()}
                  style={({ pressed }) => ({
                    alignItems: "center",
                    flexDirection: "row",
                    gap: 4,
                    minHeight: 44,
                    opacity: pressed ? 0.6 : 1,
                    paddingHorizontal: 6,
                  })}
                >
                  <Ionicons color={colors.accent} name="arrow-undo" size={16} />
                  <AppText tone="accent" variant="heading">
                    Undo
                  </AppText>
                </Pressable>
              </View>
            ) : null}

            {saveError?.field === "general" ? (
              <ErrorNotice message={saveError.message} />
            ) : null}

            <View onLayout={remember("with")}>
              <WithPicker
                adding={createFriend.isPending}
                directory={directory}
                error={errorFor("with")}
                groupId={state.groupId}
                groups={directoryQuery.groups}
                meId={me.id}
                onAddPerson={(name) => void addPerson(name)}
                onChange={(personIds, groupId) => {
                  if (groupId === null && state.groupId !== null) {
                    const warning = groupRemovalWarning(state)
                    if (warning !== null) {
                      Alert.alert(
                        "Remove the group?",
                        warning,
                        [
                          { style: "cancel", text: "Keep group" },
                          {
                            onPress: () =>
                              dispatch({
                                personIds,
                                type: "removeGroup",
                              }),
                            style: "destructive",
                            text: "Remove items",
                          },
                        ],
                        { cancelable: true }
                      )
                      return
                    }
                  }
                  if (groupId !== state.groupId) {
                    const group = groupId
                      ? directoryQuery.groups.find(
                          (group) => group.id === groupId
                        )
                      : undefined
                    dispatch({
                      currency: group?.currency,
                      groupId,
                      members: group
                        ? liveMembers(group.members)
                        : personIds.map((id) => ({ id, weight: null })),
                      type: "setGroup",
                    })
                  } else {
                    dispatch({ type: "setPeople", personIds })
                  }
                }}
                onQueryChange={setWithQuery}
                onSelectGroup={(group) => {
                  dispatch({
                    currency: group.currency,
                    groupId: group.id,
                    members: liveMembers(group.members),
                    type: "setGroup",
                  })
                  setWithQuery("")
                }}
                people={peoplePool}
                peopleLoading={directoryQuery.peopleLoading}
                personIds={state.peopleIds}
                query={withQuery}
              />
            </View>

            <View onLayout={remember("description")} style={{ gap: 6 }}>
              <View
                style={{ alignItems: "center", flexDirection: "row", gap: 10 }}
              >
                <CategoryPicker
                  categories={categories}
                  invalid={errorFor("category") !== null}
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
                  ref={descriptionRef}
                  selectionColor={colors.accent}
                  style={[
                    styles.description,
                    {
                      backgroundColor: colors.card,
                      borderColor: errorFor("description")
                        ? colors.owe
                        : colors.fieldBorder,
                      color: colors.ink,
                      fontFamily: fonts.body,
                    },
                  ]}
                  value={state.description}
                />
              </View>
              {errorFor("category") ? (
                <View onLayout={remember("category-error", "description")}>
                  {fieldErrorText(errorFor("category") ?? "")}
                </View>
              ) : null}
              {errorFor("description")
                ? fieldErrorText(errorFor("description") ?? "")
                : null}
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
                inputRef={amountRef}
                onUseRateHint={applyRateHint}
                rateHint={rateHint}
              />
            </View>

            <View onLayout={remember("sentence")} style={{ gap: 10 }}>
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
                activePanel={state.activePanel}
                payerNames={payerNames}
                splitMethod={state.splitMethod}
              />
              {state.activePanel === "paid" ? (
                <View onLayout={remember("paid-panel", "sentence")}>
                  <PaidByPanel
                    onErrorLayout={remember("payer-error", "paid-panel")}
                    directory={directory}
                    dispatch={dispatch}
                    error={errorFor("payer")}
                    showAllocation={
                      !allocationErrors.some((error) => error.field === "payer")
                    }
                    rememberFields={remember("paid-fields", "paid-panel")}
                    fieldFocus={(personId) => {
                      const key = `paid-${personId}`
                      return {
                        onBlur: releaseOnBlur(key),
                        onFocus: revealOnFocus(key),
                        onLayout: remember(key, "paid-fields"),
                      }
                    }}
                    meId={me.id}
                    state={state}
                  />
                </View>
              ) : null}
              {state.activePanel === "split" ? (
                <View onLayout={remember("split-panel", "sentence")}>
                  <SplitPanel
                    currency={state.currency}
                    onErrorLayout={remember("split-error", "split-panel")}
                    defaultSplitGroup={defaultSplitGroup}
                    directory={directory}
                    dispatch={dispatch}
                    error={errorFor("split")}
                    showAllocation={
                      !allocationErrors.some((error) => error.field === "split")
                    }
                    rememberFields={remember("split-fields", "split-panel")}
                    fieldFocus={(personId) => {
                      const key = `split-${personId}`
                      return {
                        onBlur: releaseOnBlur(key),
                        onFocus: revealOnFocus(key),
                        onLayout: remember(key, "split-fields"),
                      }
                    }}
                    previewError={shownPreviewError}
                    meId={me.id}
                    pending={
                      previewable &&
                      previewByPerson === null &&
                      previewError === null
                    }
                    preview={previewByPerson}
                    state={state}
                  />
                </View>
              ) : null}
              {errorFor("payer") && state.activePanel !== "paid"
                ? fieldErrorText(errorFor("payer") ?? "")
                : null}
              {errorFor("split") && state.activePanel !== "split"
                ? fieldErrorText(errorFor("split") ?? "")
                : null}
            </View>

            <View onLayout={remember("date")} style={{ gap: 10 }}>
              <DateRow
                date={state.date}
                originalDate={originalDate}
                onChange={(date) => dispatch({ type: "setDate", value: date })}
                trailing={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: moreOpen }}
                    hitSlop={8}
                    onPress={() => setMoreOpen((current) => !current)}
                    style={({ pressed }) => ({
                      alignItems: "center",
                      flexDirection: "row",
                      gap: 4,
                      justifyContent: "center",
                      minHeight: 44,
                      minWidth: 44,
                      opacity: pressed ? 0.6 : 1,
                      paddingHorizontal: 8,
                    })}
                  >
                    <AppText tone="accent" variant="small">
                      {moreOpen ? "Less" : "More"}
                    </AppText>
                    <Ionicons
                      color={colors.accent}
                      name={moreOpen ? "chevron-up" : "chevron-down"}
                      size={14}
                    />
                  </Pressable>
                }
              />
              {errorFor("date") ? fieldErrorText(errorFor("date") ?? "") : null}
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
                      borderColor: colors.fieldBorder,
                      color: colors.ink,
                      fontFamily: fonts.body,
                    },
                  ]}
                  textAlignVertical="top"
                  value={state.notes}
                />

                <View onLayout={remember("repeat", "notes")}>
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
                  {errorFor("repeat") ? (
                    <View
                      onLayout={remember("repeat-error", "repeat")}
                      style={{ marginTop: 6 }}
                    >
                      {fieldErrorText(errorFor("repeat") ?? "")}
                    </View>
                  ) : null}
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
          </ScrollView>

          <View
            onLayout={(event) =>
              setFooterHeight(event.nativeEvent.layout.height)
            }
          >
            <FormFooter>
              {saving
                ? null
                : allocationErrors.map((error) => (
                    <Pressable
                      accessibilityHint="Shows the fields to correct"
                      accessibilityLiveRegion="polite"
                      accessibilityRole="button"
                      key={error.field}
                      onPress={() => {
                        const panel = error.field === "payer" ? "paid" : "split"
                        dispatchRaw({ type: "setPanel", panel })
                        setErrorScroll({ key: `${panel}-panel` })
                      }}
                      style={({ pressed }) => ({
                        justifyContent: "center",
                        minHeight: 44,
                        opacity: pressed ? 0.6 : 1,
                      })}
                    >
                      <AppText tone="owe" variant="small">
                        {error.message}
                      </AppText>
                    </Pressable>
                  ))}
              <View style={{ flexDirection: "row", gap: 10 }}>
                {state.mode === "create" ? (
                  <Button
                    accessibilityLabel={SAVE_AND_ADD_LABEL}
                    disabled={
                      saving || createFriend.isPending || allocationBlocked
                    }
                    label="Save & new"
                    onPress={() => void save("another")}
                    style={{
                      opacity:
                        previewable || allocationBlocked ? undefined : 0.6,
                    }}
                    variant="ghost"
                  />
                ) : null}
                <Button
                  disabled={createFriend.isPending || allocationBlocked}
                  label="Save"
                  loading={saving}
                  onPress={() => void save("close")}
                  style={{
                    flex: 1,
                    opacity: previewable || allocationBlocked ? undefined : 0.6,
                  }}
                />
              </View>
            </FormFooter>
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

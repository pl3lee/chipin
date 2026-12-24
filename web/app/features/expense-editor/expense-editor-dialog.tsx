import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { guessCategory } from "@chipin/core/category-guess"
import { shortDateLabel, todayISO } from "@chipin/core/date"
import {
  buildExpenseInput,
  canPreview,
  type EditorErrorAnchor,
  type ExpenseEditorAction,
  type ExpenseEditorState,
  expenseEditorReducer,
  type FieldError,
  groupRemovalWarning,
  initialState,
  itemTotalMinor,
  liveMembers,
  offsetDateISO,
  payerNames,
  REPEAT_LABELS,
  REPEAT_OPTIONS,
  type RepeatOption,
  type SavedExpenseNotice,
  savedExpenseText,
  validateExpenseEditorErrors,
} from "@chipin/core/expense-editor"
import type {
  Expense,
  Input as ExpenseInput,
} from "@chipin/core/generated/model"
import { formatMoney, fromMinor } from "@chipin/core/money"
import {
  displayName,
  type EditorPerson,
  expensePeople,
  toEditorPerson,
} from "@chipin/core/person"
import { rateHintTarget } from "@chipin/core/rate-hint"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, ChevronDown, CircleAlert, Undo2 } from "lucide-react"
import {
  type Dispatch,
  useCallback,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { toast } from "sonner"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog"
import { Button } from "~/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { nativeControlClassName } from "~/components/ui/native-field"
import { Textarea } from "~/components/ui/textarea"
import { errorMessage } from "~/features/shell/error-message"
import {
  postV1ExpensesPreview,
  useGetV1Categories,
  useGetV1ExpensesByExpenseId,
  useGetV1Groups,
  useGetV1Me,
  usePostV1Friends,
} from "~/generated/api/client"
import { useDebouncedValue } from "~/hooks/use-debounced-value"
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"
import { cn } from "~/lib/utils"
import { AmountField } from "./amount-field"
import {
  CategoryPicker,
  type EditorCategory,
  fallbackCategories,
} from "./category-picker"
import type { ExpenseEditorOpenOptions } from "./editor-context"
import { EditorFooter } from "./editor-footer"
import { PaidByPanel } from "./paid-by-panel"
import { ReceiptField } from "./receipt-field"
import { SentenceSummary } from "./sentence-summary"
import { SplitPanel } from "./split-panel"
import { useEditorDirectory } from "./use-editor-data"
import { runExpenseUndo, useExpenseSave } from "./use-expense-save"
import { useRateHint } from "./use-rate-hint"
import { WithPicker } from "./with-picker"

export type ExpenseEditorDialogProps = {
  onClose: () => void
  open: boolean
  options: ExpenseEditorOpenOptions
}

const newCategoryList = (
  categories:
    | { id: string; label: string; section: string; section_label: string }[]
    | null
): EditorCategory[] =>
  categories && categories.length > 0
    ? categories.map((category) => ({
        id: category.id,
        label: category.label,
        section: category.section,
        sectionLabel: category.section_label,
      }))
    : [...fallbackCategories]

const ERROR_REGION_IDS: Record<EditorErrorAnchor, string> = {
  amount: "expense-amount",
  category: "expense-category",
  date: "expense-date",
  description: "expense-description",
  payer: "expense-payer-error",
  repeat: "expense-repeat",
  split: "expense-split-error",
  with: "expense-with",
}

const PANEL_IDS: Partial<Record<EditorErrorAnchor, string>> = {
  payer: "expense-payer-panel",
  split: "expense-split-panel",
}

const controlSelector =
  'input:not([disabled]):not([type="hidden"]):not([tabindex="-1"]), textarea:not([disabled]), select:not([disabled])'

// The control an error belongs to, where the region holds other controls that
// would take focus first: With holds Remove group, Date holds Today.
const FOCUS_IDS: Partial<Record<EditorErrorAnchor, string>> = {
  date: "expense-date-input",
  description: "expense-description-input",
  with: "expense-with-input",
}

// A panel with no input to focus leaves its error region focusable through the
// tabIndex the region carries.
type PreviewDelayStore = {
  listeners: Set<() => void>
  settled: string | null
}

const useSettledPreview = (
  draft: string | null,
  delayMs = 150
): string | null => {
  const [store] = useState<PreviewDelayStore>(() => ({
    listeners: new Set(),
    settled: null,
  }))
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      store.listeners.add(onStoreChange)
      if (store.settled !== null) {
        store.settled = null
        for (const listener of store.listeners) {
          listener()
        }
      }
      if (draft === null) {
        return () => {
          store.listeners.delete(onStoreChange)
        }
      }
      const timer = window.setTimeout(() => {
        store.settled = draft
        for (const listener of store.listeners) {
          listener()
        }
      }, delayMs)
      return () => {
        window.clearTimeout(timer)
        store.listeners.delete(onStoreChange)
      }
    },
    [delayMs, draft, store]
  )
  return useSyncExternalStore(
    subscribe,
    () => store.settled,
    () => null
  )
}

const focusErrorTarget = (anchor: EditorErrorAnchor) => {
  const region = document.getElementById(ERROR_REGION_IDS[anchor])
  region?.scrollIntoView({ block: "start" })
  const focusId = FOCUS_IDS[anchor]
  const panelId = PANEL_IDS[anchor]
  const target =
    focusId !== undefined
      ? (document.getElementById(focusId) ?? region)
      : panelId === undefined
        ? (region?.querySelector<HTMLElement>(
            `${controlSelector}, button:not([disabled]), a[href]`
          ) ?? region)
        : (document
            .getElementById(panelId)
            ?.querySelector<HTMLElement>(controlSelector) ?? region)
  target?.focus({ preventScroll: true })
}

export function ExpenseEditorDialog({
  onClose,
  open,
  options,
}: ExpenseEditorDialogProps) {
  const meQuery = useGetV1Me({ query: { enabled: open } })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { enabled: open } }
  )
  const categoriesQuery = useGetV1Categories({ query: { enabled: open } })
  const targetId = options.expenseId ?? options.duplicateOfId ?? ""
  const expenseQuery = useGetV1ExpensesByExpenseId(targetId, {
    query: { enabled: open && targetId !== "" },
  })
  const [today] = useState(() => todayISO())

  const meBody = successData(meQuery.data?.data)
  const me = meBody ? toEditorPerson(meBody) : null
  const groups = useMemo(
    () =>
      (successData(groupsQuery.data?.data)?.groups ?? []).map((group) => ({
        currency: group.default_currency,
        id: group.id,
        members: (group.members ?? []).map((member) => ({
          id: member.id,
          isDeleted: member.is_deleted,
          weight: member.default_weight ?? null,
        })),
        name: group.name,
      })),
    [groupsQuery.data]
  )
  const expense = successData(expenseQuery.data?.data)
  const loadError = meQuery.error ?? groupsQuery.error ?? expenseQuery.error
  const loadMessage = expenseQuery.error
    ? "Couldn't load this expense."
    : "Couldn't load the form."
  const groupsLoaded = successData(groupsQuery.data?.data) !== null
  const blockingError =
    loadError !== null &&
    ((meQuery.error !== null && me === null) ||
      (groupsQuery.error !== null && !groupsLoaded) ||
      (expenseQuery.error !== null && targetId !== "" && !expense))
  const ready =
    open &&
    me !== null &&
    !groupsQuery.isLoading &&
    (targetId === "" || (!expenseQuery.isLoading && expense !== null))

  const seedState = useMemo(
    () =>
      ready && me
        ? initialState<File>({
            date: today,
            defaultCurrency: meBody?.default_currency ?? "USD",
            duplicateOfId: options.duplicateOfId,
            expense,
            expenseId: options.expenseId,
            groupId: options.groupId,
            groups,
            meId: me.id,
            personIds: options.personIds,
          })
        : null,
    [ready, me, meBody, expense, groups, options, today]
  )

  const categories = newCategoryList(
    successData(categoriesQuery.data?.data)?.categories ?? null
  )

  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent
        className="ph-no-capture flex max-h-[min(92svh,880px)] w-[calc(100vw-2rem)] max-w-2xl flex-col gap-0 overflow-hidden p-0 max-sm:top-0 max-sm:left-0 max-sm:h-svh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0"
        onKeyDown={stopHotkeyPropagation}
      >
        <DialogHeader className="shrink-0 border-border border-b px-5 py-4 sm:px-6">
          <DialogTitle>
            {targetId === options.duplicateOfId && targetId !== ""
              ? "Duplicate expense"
              : options.expenseId
                ? "Edit expense"
                : "Add expense"}
          </DialogTitle>
        </DialogHeader>
        {ready && seedState && me && !blockingError ? (
          <ExpenseEditorForm
            categories={categories}
            initialState={seedState}
            me={me}
            onClose={onClose}
            originalDate={options.duplicateOfId ? expense?.date : undefined}
            previousExpense={options.expenseId ? (expense ?? null) : null}
            seedPeople={expense ? expensePeople(expense) : []}
          />
        ) : blockingError ? (
          <div className="space-y-4 px-5 py-6 sm:px-6">
            <p className="flex items-start gap-2 text-destructive text-sm">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {loadMessage}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                onClick={() => {
                  void meQuery.refetch()
                  void groupsQuery.refetch()
                  void expenseQuery.refetch()
                }}
                type="button"
                variant="outline"
              >
                Try again
              </Button>
            </div>
          </div>
        ) : (
          <EditorSkeleton />
        )}
      </DialogContent>
    </Dialog>
  )
}

function EditorSkeleton() {
  return (
    <div className="min-h-0 flex-1 space-y-4 p-5 sm:p-6">
      <div className="h-10 animate-pulse rounded-md bg-muted" />
      <div className="h-11 animate-pulse rounded-md bg-muted" />
      <div className="h-11 animate-pulse rounded-md bg-muted" />
      <div className="h-24 animate-pulse rounded-md bg-muted" />
      <div className="h-10 w-2/3 animate-pulse rounded-md bg-muted" />
    </div>
  )
}

type ExpenseEditorFormProps = {
  categories: readonly EditorCategory[]
  initialState: ExpenseEditorState<File>
  me: EditorPerson
  onClose: () => void
  originalDate?: string
  previousExpense: Expense | null
  seedPeople: EditorPerson[]
}

function ExpenseEditorForm({
  categories,
  initialState,
  me,
  onClose,
  originalDate,
  previousExpense,
  seedPeople,
}: ExpenseEditorFormProps) {
  const queryClient = useQueryClient()
  const [seed] = useState(() => ({ previousExpense, state: initialState }))
  const [state, dispatchRaw] = useReducer(expenseEditorReducer, seed.state)
  const [withQuery, setWithQuery] = useState("")
  const debouncedQuery = useDebouncedValue(withQuery, 180)
  const [extraPeople, setExtraPeople] = useState<EditorPerson[]>(seedPeople)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [receiptPreview, setReceiptPreview] = useState<{
    file: File
    url: string
  } | null>(null)
  const receiptPreviewUrlRef = useRef<string | null>(null)
  const setReceiptPreviewFile = (file: File | null) => {
    if (receiptPreviewUrlRef.current !== null) {
      URL.revokeObjectURL(receiptPreviewUrlRef.current)
      receiptPreviewUrlRef.current = null
    }
    if (file === null) {
      setReceiptPreview(null)
      return
    }
    const url = URL.createObjectURL(file)
    receiptPreviewUrlRef.current = url
    setReceiptPreview({ file, url })
  }
  const [rateStatus, setRateStatus] = useState("")
  const [moreOpen, setMoreOpen] = useState(
    initialState.notes.trim() !== "" ||
      initialState.receiptUrl !== null ||
      initialState.receipt !== null ||
      initialState.repeat !== "none"
  )
  const today = todayISO()
  const yesterday = offsetDateISO(-1)
  const sourceDate =
    state.duplicateOfId && originalDate !== today ? originalDate : undefined
  const customDate =
    state.date !== today &&
    state.date !== yesterday &&
    state.date !== sourceDate

  const directoryQuery = useEditorDirectory(debouncedQuery)
  const directory = useMemo(() => {
    const map = { ...directoryQuery.directory }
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

  const createFriend = usePostV1Friends()
  const input = buildExpenseInput(state)
  const previewable = canPreview(state)
  const previewKey = JSON.stringify(input)
  const editingExpenseId = state.expenseId
  const previewDraft = previewable
    ? `${previewNonce}\u0000${editingExpenseId ?? ""}\u0000${previewKey}`
    : null
  const settledPreviewDraft = useSettledPreview(previewDraft)
  const previewReady =
    previewDraft !== null && settledPreviewDraft === previewDraft
  const previewQuery = useQuery({
    enabled: previewReady,
    queryFn: async ({ signal }) => {
      const response = await postV1ExpensesPreview(
        JSON.parse(previewKey) as ExpenseInput,
        editingExpenseId ? { expense_id: editingExpenseId } : undefined,
        { signal }
      )
      const body = successData(response.data)
      if (!body) {
        throw new Error("Couldn't preview this split.")
      }
      return {
        expenseId: editingExpenseId,
        key: previewKey,
        shares: body.shares ?? [],
      }
    },
    gcTime: 0,
    queryKey: ["expense-preview", settledPreviewDraft],
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
    staleTime: 0,
  })
  const matchingPreview =
    previewReady &&
    previewQuery.data?.key === previewKey &&
    previewQuery.data.expenseId === editingExpenseId
      ? previewQuery.data
      : null
  const previewError =
    previewReady && previewQuery.isError
      ? errorMessage(previewQuery.error)
      : null
  const previewShares = matchingPreview?.shares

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
  const effectiveCategory = state.categoryId ?? guessCategory(state.description)
  const payerDisplayNames = payerNames(state, me.id, (personId) =>
    displayName(directory[personId], me.id, "someone")
  )

  const applyRateHint = () => {
    if (!rateHint) {
      return
    }
    setRateStatus(
      `Amount changed to ${formatMoney(rateHint.convertedMinor, rateHint.targetCurrency)} in ${rateHint.targetCurrency}.`
    )
    dispatch({ type: "setCurrency", currency: rateHint.targetCurrency })
    dispatch({
      type: "setAmount",
      value: fromMinor(rateHint.convertedMinor, rateHint.targetCurrency),
    })
  }

  const togglePanel = (panel: "paid" | "split") => {
    dispatch({
      type: "setPanel",
      panel: state.activePanel === panel ? null : panel,
    })
  }

  const addingPersonRef = useRef(false)
  const stateRef = useRef(state)
  stateRef.current = state

  const addPerson = (name: string) => {
    addingPersonRef.current = true
    createFriend.mutate(
      { data: { name } },
      {
        onError: (error) => toast.error(errorMessage(error)),
        onSettled: () => {
          addingPersonRef.current = false
        },
        onSuccess: (response) => {
          const created = successData(response.data)
          if (!created) {
            toast.error("ChipIn couldn't add that person.")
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
        },
      }
    )
  }

  const removeReceipt = () => {
    if (state.receipt) {
      setReceiptPreviewFile(null)
      dispatch({ type: "setReceipt", receipt: null })
      return
    }
    dispatch({ type: "removeReceipt" })
  }

  const acceptFile = (file: File | null | undefined) => {
    if (!file) {
      return
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("That receipt is larger than 10 MB.")
      return
    }
    setReceiptPreviewFile(file)
    dispatch({ type: "setReceipt", receipt: file })
  }

  const [savedNotice, setSavedNotice] = useState<SavedExpenseNotice | null>(
    null
  )
  const [pendingGroupRemoval, setPendingGroupRemoval] = useState<{
    personIds: string[]
    warning: string
  } | null>(null)
  const scrollRef = useRef<HTMLDivElement | null>(null)

  const undoSavedNotice = async () => {
    if (!savedNotice) {
      return
    }
    const undone = await runExpenseUndo(queryClient, savedNotice.expenseId, {
      kind: "delete",
    })
    if (undone) {
      setSavedNotice(null)
    }
  }

  const { attachMount, save, saveError, saving } = useExpenseSave({
    addingPerson: addingPersonRef,
    dispatch: dispatchRaw,
    meId: me.id,
    onAddAnother: (notice) => {
      setSavedNotice(notice)
      setMoreOpen(false)
      setPreviewNonce((value) => value + 1)
      setReceiptPreviewFile(null)
      setRateStatus("")
      setWithQuery("")
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: 0 }))
    },
    onClose,
    previousExpense: seed.previousExpense,
    state,
    members: activeGroup ? liveMembers(activeGroup.members) : undefined,
  })
  const attachRoot = useCallback(
    (node: HTMLDivElement | null) => {
      attachMount(node)
      if (node === null && receiptPreviewUrlRef.current !== null) {
        URL.revokeObjectURL(receiptPreviewUrlRef.current)
        receiptPreviewUrlRef.current = null
      }
    },
    [attachMount]
  )

  // The draft and every panel control are frozen while a save runs, so what was
  // submitted is what lands; a refused save thaws them and keeps its field error.
  const dispatch: Dispatch<ExpenseEditorAction<File>> = (action) => {
    if (saving) {
      return
    }
    dispatchRaw(action)
  }
  const revealedRef = useRef<FieldError | null>(null)

  // The error's owner is opened first when it is collapsed, so the reveal runs
  // against the render that holds the message. It is spent for this error, and
  // a draft change clears the error, which cancels a reveal that has not run.
  useLayoutEffect(() => {
    if (saveError === null) {
      revealedRef.current = null
      return
    }
    if (revealedRef.current === saveError) {
      return
    }
    if (saveError.field === "general") {
      revealedRef.current = saveError
      scrollRef.current?.scrollTo({ top: 0 })
      return
    }
    const anchor = saveError.field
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
    const frame = requestAnimationFrame(() => focusErrorTarget(anchor))
    return () => cancelAnimationFrame(frame)
  }, [saveError, state.activePanel, moreOpen])

  const draftErrors = validateExpenseEditorErrors(state)
  const fieldErrors: FieldError[] =
    saveError === null
      ? []
      : [
          saveError,
          ...draftErrors.filter((error) => error.field !== saveError.field),
        ]

  const errorFor = (field: FieldError["field"]) =>
    fieldErrors.find((error) => error.field === field)?.message ?? null

  // The preview's refusal is guidance until submitting shows the same sentence
  // at its own control; saying it twice on one screen is a duplicate.
  const shownPreviewError =
    previewError !== null && previewError === saveError?.message
      ? null
      : previewError

  const itemizedTotal = itemTotalMinor(state)
  const savedNoticeText = savedNotice
    ? savedExpenseText(
        "saved",
        savedNotice.description,
        savedNotice.amountMinor,
        savedNotice.currency
      )
    : null

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDownCapture={(event) => {
        if (saving && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault()
        }
      }}
      onPaste={(event) => {
        const file = [...event.clipboardData.files].find((candidate) =>
          candidate.type.startsWith("image/")
        )
        if (!file) {
          return
        }
        event.preventDefault()
        acceptFile(file)
      }}
      ref={attachRoot}
    >
      {/* One live region for the current failure, outside the frozen body, so a
          refused save is announced once without moving focus. */}
      <p className="sr-only" role="alert">
        {saveError?.message ?? ""}
      </p>
      <div
        aria-busy={saving}
        className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6"
        inert={saving}
        ref={scrollRef}
      >
        {savedNotice ? (
          <div className="flex items-center gap-2 rounded-[10px] border border-primary/30 bg-accent px-3 py-2.5 text-sm">
            <Check className="size-4 shrink-0 text-primary" />
            <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">
              {savedNoticeText?.lead}
              <span className="font-mono tabular-nums">
                {savedNoticeText?.amount}
              </span>
            </span>
            <Button
              onClick={() => void undoSavedNotice()}
              size="xs"
              type="button"
              variant="ghost"
            >
              <Undo2 />
              Undo
            </Button>
          </div>
        ) : null}
        {saveError?.field === "general" ? (
          <p className="flex items-start gap-2 rounded-[10px] border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-destructive text-sm">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {saveError.message}
          </p>
        ) : null}
        <div id="expense-with">
          <WithPicker
            adding={createFriend.isPending}
            directory={directory}
            error={errorFor("with")}
            groupId={state.groupId}
            groups={directoryQuery.groups}
            meId={me.id}
            onAddPerson={addPerson}
            onChange={(personIds, groupId) => {
              if (groupId === null && state.groupId !== null) {
                const warning = groupRemovalWarning(state)
                if (warning !== null) {
                  setPendingGroupRemoval({ personIds, warning })
                  return
                }
              }
              if (groupId !== state.groupId) {
                const group = groupId
                  ? directoryQuery.groups.find((group) => group.id === groupId)
                  : undefined
                dispatch({
                  type: "setGroup",
                  currency: group?.currency,
                  groupId,
                  members: group
                    ? liveMembers(group.members)
                    : personIds.map((id) => ({ id, weight: null })),
                })
              } else {
                dispatch({ type: "setPeople", personIds })
              }
            }}
            onQueryChange={setWithQuery}
            onSelectGroup={(group) => {
              dispatch({
                type: "setGroup",
                currency: group.currency,
                groupId: group.id,
                members: liveMembers(group.members),
              })
              setWithQuery("")
            }}
            people={peoplePool}
            peopleLoading={directoryQuery.peopleLoading}
            personIds={state.peopleIds}
            query={withQuery}
          />
        </div>

        <div className="space-y-1.5" id="expense-description">
          <div className="flex items-center gap-2">
            <div id="expense-category">
              <CategoryPicker
                categories={categories}
                errorId={
                  errorFor("category") ? "expense-category-error" : undefined
                }
                onChange={(categoryId) =>
                  dispatch({ type: "setCategory", categoryId })
                }
                picked={state.categoryId !== null}
                value={effectiveCategory}
              />
            </div>
            <Input
              aria-describedby={
                errorFor("description")
                  ? "expense-description-error"
                  : undefined
              }
              aria-invalid={errorFor("description") ? true : undefined}
              aria-label="Description"
              id="expense-description-input"
              autoFocus
              className={cn(
                "h-11 flex-1 text-base",
                errorFor("description") && "border-destructive"
              )}
              onChange={(event) =>
                dispatch({ type: "setDescription", value: event.target.value })
              }
              placeholder="What was it for?"
              value={state.description}
            />
          </div>
          {errorFor("category") ? (
            <p
              className="flex items-center gap-1.5 text-destructive text-xs"
              id="expense-category-error"
            >
              <CircleAlert className="size-3.5 shrink-0" />
              {errorFor("category")}
            </p>
          ) : null}
          {errorFor("description") ? (
            <p
              className="flex items-center gap-1.5 text-destructive text-xs"
              id="expense-description-error"
            >
              <CircleAlert className="size-3.5 shrink-0" />
              {errorFor("description")}
            </p>
          ) : null}
        </div>

        <AmountField
          amount={state.amount}
          currency={state.currency}
          error={errorFor("amount")}
          itemized={state.splitMethod === "itemized"}
          itemizedTotalMinor={itemizedTotal}
          onAmountChange={(value) => {
            setRateStatus("")
            dispatch({ type: "setAmount", value })
          }}
          onCurrencyChange={(currency) => {
            setRateStatus("")
            dispatch({ type: "setCurrency", currency })
          }}
          onUseRateHint={applyRateHint}
          rateHint={rateHint}
          rateStatus={rateStatus}
        />

        <div className="space-y-2">
          <SentenceSummary
            activePanel={
              state.activePanel === "paid" || state.activePanel === "split"
                ? state.activePanel
                : null
            }
            onTogglePanel={togglePanel}
            payerNames={payerDisplayNames}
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
              currency={state.currency}
              defaultSplitGroup={defaultSplitGroup}
              directory={directory}
              dispatch={dispatch}
              error={errorFor("split")}
              previewError={shownPreviewError}
              meId={me.id}
              pending={previewable && matchingPreview === null}
              preview={previewByPerson}
              state={state}
            />
          ) : null}
          {errorFor("payer") && state.activePanel !== "paid" ? (
            <p className="flex items-center gap-1.5 text-destructive text-xs">
              <CircleAlert className="size-3.5 shrink-0" />
              {errorFor("payer")}
            </p>
          ) : null}
          {errorFor("split") && state.activePanel !== "split" ? (
            <p className="flex items-center gap-1.5 text-destructive text-xs">
              <CircleAlert className="size-3.5 shrink-0" />
              {errorFor("split")}
            </p>
          ) : null}
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5 sm:gap-2"
          id="expense-date"
        >
          {[
            { value: today, label: "Today" },
            ...(sourceDate === yesterday
              ? []
              : [{ value: yesterday, label: "Yesterday" }]),
            ...(sourceDate
              ? [
                  {
                    value: sourceDate,
                    label: `Original date · ${shortDateLabel(sourceDate)}`,
                  },
                ]
              : []),
          ].map(({ value, label }) => (
            <Button
              aria-describedby={
                value === today && state.duplicateOfId
                  ? "expense-copy-date"
                  : undefined
              }
              aria-pressed={state.date === value}
              className={cn(
                "min-h-11 rounded-md border px-2.5 text-sm sm:min-h-9 sm:px-3",
                state.date === value
                  ? "border-primary/40 bg-secondary text-secondary-foreground"
                  : "border-input bg-card text-foreground hover:bg-muted"
              )}
              key={value}
              onClick={() => dispatch({ type: "setDate", value })}
              size="sm"
              type="button"
              variant="outline"
            >
              {label}
            </Button>
          ))}
          <label
            className={cn(
              "relative inline-flex min-h-11 cursor-pointer items-center rounded-md border px-2.5 text-sm transition-colors focus-within:ring-2 focus-within:ring-ring/40 sm:min-h-9 sm:px-3",
              customDate
                ? "border-primary/40 bg-secondary text-secondary-foreground"
                : "border-input bg-card text-foreground hover:bg-muted"
            )}
          >
            {customDate ? shortDateLabel(state.date) : "Pick a date"}
            <input
              aria-describedby={
                errorFor("date") ? "expense-date-error" : undefined
              }
              aria-invalid={errorFor("date") ? true : undefined}
              aria-label="Date"
              className="absolute inset-0 size-full cursor-pointer opacity-0"
              id="expense-date-input"
              onChange={(event) =>
                dispatch({ type: "setDate", value: event.target.value })
              }
              type="date"
              value={customDate ? state.date : ""}
            />
          </label>
          <Button
            aria-expanded={moreOpen}
            className="min-h-11 sm:min-h-9"
            onClick={() => setMoreOpen((open) => !open)}
            size="sm"
            type="button"
            variant="ghost"
          >
            More
            <ChevronDown
              className={cn(
                "size-3.5 transition-transform",
                moreOpen && "rotate-180"
              )}
            />
          </Button>
          {state.duplicateOfId ? (
            <p
              className="basis-full text-muted-foreground text-xs"
              id="expense-copy-date"
            >
              Copies start with today’s date.
            </p>
          ) : null}
          {errorFor("date") ? (
            <p
              className="flex w-full items-center gap-1.5 text-destructive text-xs"
              id="expense-date-error"
            >
              <CircleAlert className="size-3.5 shrink-0" />
              {errorFor("date")}
            </p>
          ) : null}
        </div>

        {moreOpen ? (
          <div className="space-y-4">
            <Textarea
              aria-label="Notes"
              className="min-h-16"
              onChange={(event) =>
                dispatch({ type: "setNotes", value: event.target.value })
              }
              placeholder="Notes (optional)"
              value={state.notes}
            />
            <div className="space-y-1.5" id="expense-repeat">
              <label className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Repeats</span>
                <select
                  aria-describedby={
                    errorFor("repeat") ? "expense-repeat-error" : undefined
                  }
                  aria-invalid={errorFor("repeat") ? true : undefined}
                  className={cn(
                    nativeControlClassName,
                    "h-9 w-auto",
                    errorFor("repeat") && "border-destructive"
                  )}
                  onChange={(event) =>
                    dispatch({
                      type: "setRepeat",
                      repeat: event.target.value as RepeatOption,
                    })
                  }
                  value={state.repeat}
                >
                  {REPEAT_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {REPEAT_LABELS[option]}
                    </option>
                  ))}
                </select>
              </label>
              {errorFor("repeat") ? (
                <p
                  className="flex items-center gap-1.5 text-destructive text-xs"
                  id="expense-repeat-error"
                >
                  <CircleAlert className="size-3.5 shrink-0" />
                  {errorFor("repeat")}
                </p>
              ) : null}
            </div>
            <ReceiptField
              file={state.receipt}
              onFile={acceptFile}
              onRemove={removeReceipt}
              previewUrl={
                receiptPreview?.file === state.receipt
                  ? receiptPreview.url
                  : null
              }
              receiptUrl={state.receiptUrl}
              removeReceipt={state.removeReceipt}
            />
          </div>
        ) : null}
      </div>

      <AlertDialog
        onOpenChange={(open) => {
          if (!open) {
            setPendingGroupRemoval(null)
          }
        }}
        open={pendingGroupRemoval !== null}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove the group?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingGroupRemoval?.warning}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground">
              Keep group
            </AlertDialogCancel>
            <AlertDialogAction
              className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => {
                const pending = pendingGroupRemoval
                setPendingGroupRemoval(null)
                if (!pending) {
                  return
                }
                dispatch({
                  personIds: pending.personIds,
                  type: "removeGroup",
                })
              }}
              variant="outline"
            >
              Remove items
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <EditorFooter
        addPersonPending={createFriend.isPending}
        editing={state.expenseId !== null}
        allocationErrors={draftErrors.filter(
          ({ field }) => field === "payer" || field === "split"
        )}
        onSave={(mode) => void save(mode)}
        saving={saving}
      />
    </div>
  )
}

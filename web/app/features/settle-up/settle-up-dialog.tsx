import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { shortDateLabel, todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import type { Person, SuggestionBody } from "@chipin/core/generated/model"
import { currencySymbol, formatMoney, fromMinor } from "@chipin/core/money"
import {
  blankDraft,
  type DraftCommit,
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
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  ChevronRight,
  Loader2,
  Plus,
  TriangleAlert,
} from "lucide-react"
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useLocation, useNavigate } from "react-router"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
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
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "~/components/ui/dialog"
import { Input } from "~/components/ui/input"
import { nativeControlClassName } from "~/components/ui/native-field"
import { Skeleton } from "~/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
import {
  isCurrentToastAccount,
  useToastAccount,
} from "~/features/shell/account-toast"
import {
  DISCARD_PAYMENT_DESCRIPTION,
  DISCARD_PAYMENT_TITLE,
  useDraftNavigationGuard,
} from "~/features/shell/draft-navigation"
import { errorMessage } from "~/features/shell/error-message"
import {
  useGetV1Friends,
  useGetV1Groups,
  useGetV1Me,
  useGetV1SettleUp,
  usePostV1Payments,
  usePutV1PaymentsByExpenseId,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"
import { cn } from "~/lib/utils"
import { showRecordedToast } from "./recorded-toast"
import type { SettleUpOpenOptions } from "./settle-up-context"

export type SettleUpDialogProps = {
  onClose: () => void
  open: boolean
  options: SettleUpOpenOptions
}

const EXPRESSION_PATTERN = /[+\-*/()]/

type PickerRowProps = {
  people: Person[]
  disabled?: boolean
  disabledId?: string
  label: string
  meId: string
  onChange: (personId: string) => void
  value: string
}

function SetupError({
  message,
  onRetry,
}: {
  message: string
  onRetry: () => void
}) {
  return (
    <div className="space-y-2">
      <p className="text-muted-foreground text-sm">{message}</p>
      <Button onClick={onRetry} size="sm" type="button" variant="outline">
        Try again
      </Button>
    </div>
  )
}

function PaymentWarning({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 text-sm dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <p>{children}</p>
    </div>
  )
}

function PersonSelect({
  disabled,
  disabledId,
  label,
  meId,
  onChange,
  people,
  value,
}: PickerRowProps) {
  const nameCounts = new Map<string, number>()
  for (const person of people) {
    nameCounts.set(person.name, (nameCounts.get(person.name) ?? 0) + 1)
  }
  const optionLabel = (person: Person) => {
    const name = displayName(person, meId)
    const duplicated = (nameCounts.get(person.name) ?? 0) > 1
    return duplicated && person.id !== meId && person.email
      ? `${name} (${person.email})`
      : name
  }
  return (
    <label className="block space-y-1">
      <span className="text-muted-foreground text-xs">{label}</span>
      <select
        className={nativeControlClassName}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">Choose a person</option>
        {people
          .filter((person) => person.id !== disabledId)
          .map((person) => (
            <option key={person.id} value={person.id}>
              {optionLabel(person)}
            </option>
          ))}
      </select>
    </label>
  )
}

function PaymentDraftGuard({
  onClose,
  onDismiss,
  pending,
  saving,
}: {
  onClose: () => void
  onDismiss: () => void
  pending: (() => void) | null
  saving: boolean
}) {
  useDraftNavigationGuard(
    "payment",
    () => (saving ? "locked" : "discard"),
    onClose
  )

  useEffect(() => {
    const warnBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    window.addEventListener("beforeunload", warnBeforeUnload)
    return () => window.removeEventListener("beforeunload", warnBeforeUnload)
  }, [])

  return (
    <AlertDialog
      onOpenChange={(next) => {
        if (!next) {
          onDismiss()
        }
      }}
      open={!saving && pending !== null}
    >
      <AlertDialogContent onKeyDown={stopHotkeyPropagation}>
        <AlertDialogHeader>
          <AlertDialogTitle>{DISCARD_PAYMENT_TITLE}</AlertDialogTitle>
          <AlertDialogDescription>
            {DISCARD_PAYMENT_DESCRIPTION}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() => {
              onDismiss()
              pending?.()
            }}
          >
            Discard
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export function SettleUpDialog({
  onClose,
  open,
  options,
}: SettleUpDialogProps) {
  const [dialog, setDialog] = useState<HTMLDivElement | null>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)
  const footerRef = useRef<HTMLDivElement>(null)
  const [keepFooterVisible, setKeepFooterVisible] = useState(false)

  useLayoutEffect(() => {
    const header = headerRef.current
    const body = bodyRef.current
    const footer = footerRef.current
    if (!dialog || !header || !body || !footer) {
      return
    }

    const updateLayout = () => {
      const available =
        dialog.clientHeight - header.offsetHeight - footer.offsetHeight
      const minimumBodyHeight = Math.min(
        body.scrollHeight,
        10 * Number.parseFloat(getComputedStyle(dialog).fontSize)
      )
      setKeepFooterVisible(available >= minimumBodyHeight)
    }

    const observer = new ResizeObserver(updateLayout)
    observer.observe(dialog)
    observer.observe(header)
    observer.observe(body)
    observer.observe(footer)
    updateLayout()
    return () => observer.disconnect()
  }, [dialog])

  useLayoutEffect(() => {
    const scrollRegion = keepFooterVisible ? bodyRef.current : dialog
    const focused = document.activeElement
    if (
      focused &&
      focused !== scrollRegion &&
      scrollRegion?.contains(focused)
    ) {
      focused.scrollIntoView({ block: "nearest" })
    }
  }, [dialog, keepFooterVisible])

  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const account = useToastAccount()
  const receiptOwner = useRef<{ account: string } | null>(null)
  useLayoutEffect(() => {
    receiptOwner.current = account ? { account } : null
    return () => {
      receiptOwner.current = null
    }
  }, [account])
  const meQuery = useGetV1Me({ query: { enabled: open } })
  const friendsQuery = useGetV1Friends({ query: { enabled: open } })
  const groupsQuery = useGetV1Groups(
    { include_archived: true },
    { query: { enabled: open } }
  )
  const editing = options.payment ?? null
  const suggestionsQuery = useGetV1SettleUp(
    { group_id: options.groupId },
    { query: { enabled: open && !editing } }
  )

  const me = successData(meQuery.data?.data)
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const suggestions =
    successData(suggestionsQuery.data?.data)?.suggestions ?? []
  const visibleSuggestions = suggestionsForPerson(
    suggestions,
    options.personId ?? null
  )
  const today = todayISO()
  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState<SuggestionBody | null>(null)
  const [thirdParty, setThirdParty] = useState(false)
  const [personal, setPersonal] = useState<PersonalDraft | null>(null)
  const [directionPicked, setDirectionPicked] = useState(false)
  const [state, setState] = useState<DraftCommit>(() =>
    editing
      ? editDraft(editing, options.groupId ?? null)
      : blankDraft({ groupId: options.groupId ?? null, today })
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const { draft, groupId: paymentGroupId } = state
  const setDraft = (patch: Partial<PaymentDraft>) =>
    setState((current) => ({
      ...current,
      draft: { ...current.draft, ...patch },
    }))

  const createPayment = usePostV1Payments()
  const updatePayment = usePutV1PaymentsByExpenseId()

  const contextGroup = groups.find((group) => group.id === paymentGroupId)
  const group = contextGroup
    ? {
        name: contextGroup.name,
        simplified: contextGroup.simplify_debts === true,
      }
    : null
  const groupName =
    contextGroup?.name ??
    (editing && paymentGroupId !== null && editing.group_id === paymentGroupId
      ? editing.group_name || undefined
      : undefined)
  const participantsQuery = paymentGroupId === null ? friendsQuery : groupsQuery
  const manualPeople = useMemo(
    () =>
      paymentPeople({
        friends,
        groupId: paymentGroupId,
        groupMembers: contextGroup?.members ?? null,
        me: me ?? null,
        participantsFailed: participantsQuery.isError,
        payment: editing,
      }),
    [contextGroup, editing, friends, me, paymentGroupId, participantsQuery]
  )

  const { amount, currency, date, fromId, notes, toId } = draft
  const setAmount = (next: string) => setDraft({ amount: next })
  const setCurrency = (next: string) => setDraft({ currency: next })
  const setDate = (next: string) => setDraft({ date: next })
  const setFromId = (next: string) => setDraft({ fromId: next })
  const setNotes = (next: string) => setDraft({ notes: next })
  const setToId = (next: string) => setDraft({ toId: next })

  const amountResult = evaluateAmountExpression(amount, currency)
  const showEvaluated = EXPRESSION_PATTERN.test(amount)
  const meId = me?.id ?? ""
  const form = paymentForm({
    draft,
    editing: editing !== null,
    group,
    groupId: paymentGroupId,
    manual,
    meId,
    people: manualPeople,
    personId: options.personId ?? null,
    recorded: editing ? paymentParties(editing) : null,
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
  const identityBlocked = editing !== null && meId === ""
  const setupReady =
    meId !== "" &&
    suggestionsQuery.isSuccess &&
    (options.groupId === undefined || groupsQuery.isSuccess)
  const setupError =
    !editing &&
    (meQuery.isError ||
      friendsQuery.isError ||
      groupsQuery.isError ||
      suggestionsQuery.isError)
  const editParticipantsError =
    editing !== null && meId !== "" && participantsQuery.isError
      ? paymentPartiesError(paymentGroupId)
      : null
  const retryParticipants = () => {
    if (paymentGroupId === null) {
      if (friendsQuery.isError) {
        void friendsQuery.refetch()
      }
      return
    }
    if (groupsQuery.isError) {
      void groupsQuery.refetch()
    }
  }
  const rowsReady = meId !== "" && suggestionsQuery.isSuccess
  const rowsPending =
    !rowsReady &&
    visibleSuggestions.length === 0 &&
    (suggestionsQuery.isPending || meQuery.isPending)
  const retrySetup = () => {
    if (meQuery.isError) {
      void meQuery.refetch()
    }
    if (friendsQuery.isError) {
      void friendsQuery.refetch()
    }
    if (groupsQuery.isError) {
      void groupsQuery.refetch()
    }
    if (suggestionsQuery.isError) {
      void suggestionsQuery.refetch()
    }
  }

  const setOtherId = (personId: string) => {
    setDraft(
      pickedPerson({
        directionPicked,
        draft,
        editing: editing !== null,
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
      personId: options.personId ?? null,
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

  const runOrAsk = (action: () => void) => {
    if (saving) {
      return
    }
    if (dirty) {
      setPending(() => action)
      return
    }
    action()
  }

  const attemptClose = () => runOrAsk(onClose)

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
      setSelected(suggestion)
      setManual(false)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setState(
        suggestionDraft({
          fallbackGroupId: options.groupId ?? null,
          suggestion,
          today,
        })
      )
      setError(null)
    })
  }

  const contextSuggestion = options.personId
    ? visibleSuggestions[0]
    : suggestions[0]

  const startManual = () => {
    runOrAsk(() => {
      const manualGroupId = options.groupId ?? null
      const manualGroup = groups.find((group) => group.id === manualGroupId)
      const currency =
        contextSuggestion?.currency ??
        manualGroup?.default_currency ??
        me?.default_currency
      setManual(true)
      setSelected(null)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setState(
        manualDraft({
          groupCurrency: currency,
          groupId: manualGroupId,
          meId,
          myCurrency: currency,
          personId: options.personId ?? null,
          suggestions,
          today,
        })
      )
      setError(null)
    })
  }

  const changeSuggestion = () => {
    runOrAsk(() => {
      setSelected(null)
      setManual(false)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setState(blankDraft({ groupId: options.groupId ?? null, today }))
      setError(null)
    })
  }

  const check = validatePaymentDraft(draft, paymentGroupId, meId || undefined)
  const amountCheckMessage =
    !check.ok &&
    draft.fromId !== "" &&
    draft.toId !== "" &&
    draft.fromId !== draft.toId
      ? check.message
      : null
  const canSubmit = formVisible && check.ok

  const projectionInput = {
    currency,
    group,
    groupId: paymentGroupId,
    iPaid,
    meId,
    otherId,
    otherName: otherName ?? "",
    personal: meInvolved,
    suggestions: suggestionsQuery.isSuccess ? suggestions : null,
  }
  const projection =
    manual &&
    !editing &&
    !thirdPartyMode &&
    check.ok &&
    successData(suggestionsQuery.data?.data) &&
    (paymentGroupId === null || groupsQuery.isSuccess)
      ? paymentProjection({
          ...projectionInput,
          paymentMinor: check.body.amount_minor,
        })
      : null

  const participantName = (personId: string) => {
    if (personId === meId) {
      return "You"
    }
    const person =
      manualPeople.find((entry) => entry.id === personId) ??
      [selected?.from, selected?.to, otherPerson].find(
        (entry) => entry?.id === personId
      )
    return person ? displayName(person, meId) : null
  }
  const payerName = participantName(fromId)
  const recipientName = participantName(toId)
  const showConfirmation = formVisible && check.ok && payerName && recipientName

  const save = async () => {
    if (!check.ok) {
      setError(check.message)
      return
    }

    setSaving(true)
    setError(null)
    const body = check.body
    const owner = receiptOwner.current

    try {
      const response = editing
        ? await updatePayment.mutateAsync({
            data: body,
            expenseId: editing.id,
          })
        : await createPayment.mutateAsync({ data: body })
      const savedPayment = successData(response.data)
      if (!savedPayment) {
        throw new Error("ChipIn couldn't record that payment.")
      }
      if (!owner || receiptOwner.current !== owner) {
        return
      }

      const current =
        owner.account === meId && (await isCurrentToastAccount(owner.account))
      if (receiptOwner.current !== owner) {
        return
      }
      void queryClient.invalidateQueries()
      if (!current) {
        onClose()
        return
      }
      showRecordedToast(
        owner.account,
        savedPayment.id,
        editing
          ? null
          : recordedForPayment({
              ...projectionInput,
              paymentMinor: body.amount_minor,
              savedPayment,
            }),
        !editing && !meInvolved && savedPayment.id
          ? () => {
              const params = new URLSearchParams(location.search)
              params.delete("conversion")
              params.set("expense", savedPayment.id)
              navigate(`${location.pathname}?${params.toString()}`, {
                preventScrollReset: true,
              })
            }
          : undefined
      )
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <Dialog
        onOpenChange={(next) => {
          if (!next) {
            attemptClose()
          }
        }}
        open={open}
      >
        <DialogContent
          className={cn(
            "ph-no-capture flex max-h-[min(92svh,760px)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 p-0 max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-h-[85svh] max-sm:w-full max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0",
            keepFooterVisible
              ? "overflow-hidden"
              : "overflow-y-auto overscroll-contain"
          )}
          onKeyDown={stopHotkeyPropagation}
          ref={setDialog}
        >
          <DialogHeader
            className="shrink-0 border-border border-b px-5 py-4"
            ref={headerRef}
          >
            <DialogTitle>{editing ? "Edit payment" : "Settle up"}</DialogTitle>
            {groupName ? (
              <DialogDescription className="truncate">
                {groupName}
              </DialogDescription>
            ) : null}
          </DialogHeader>

          <div
            className={cn(
              "min-h-0 space-y-4 px-5 py-4",
              keepFooterVisible ? "flex-1 overflow-y-auto" : "flex-none"
            )}
            ref={bodyRef}
          >
            {!editing && !formVisible ? (
              <div className="space-y-2">
                {setupError ? (
                  <SetupError
                    message="ChipIn couldn't load your balances."
                    onRetry={retrySetup}
                  />
                ) : null}
                {rowsReady || visibleSuggestions.length > 0 ? (
                  <div className="divide-y divide-border/70 overflow-hidden rounded-[10px] border border-border bg-card">
                    {visibleSuggestions.length === 0 ? (
                      <p className="px-3 py-2.5 text-muted-foreground text-sm">
                        Nothing outstanding right now.
                      </p>
                    ) : null}
                    {visibleSuggestions.map((suggestion) => {
                      const line = suggestionLine(suggestion, me?.id ?? "")
                      const active = isSelected(suggestion)
                      return (
                        <button
                          aria-pressed={active}
                          disabled={saving}
                          className={cn(
                            "flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted",
                            active && "bg-accent/50"
                          )}
                          key={`${suggestion.from.id}-${suggestion.to.id}-${suggestion.currency}-${suggestion.group_id ?? "direct"}`}
                          onClick={() => applySuggestion(suggestion)}
                          type="button"
                        >
                          <PersonAvatar
                            id={line.other.id}
                            isPlaceholder={line.other.is_placeholder}
                            name={line.other.name}
                            size="sm"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block">
                              {line.beforeName ? `${line.beforeName} ` : null}
                              <span className="font-medium">
                                {displayName(line.other, me?.id ?? "")}
                              </span>
                              {line.afterName ? ` ${line.afterName} ` : " "}
                              <Money
                                amountMinor={suggestion.amount_minor}
                                className="font-medium"
                                currency={suggestion.currency}
                                tone={line.iOwe ? "owe" : "owed"}
                              />
                            </span>
                            {suggestion.group_id &&
                            suggestion.group_id !== options.groupId ? (
                              <span className="block text-muted-foreground text-xs">
                                {groups.find(
                                  (group) => group.id === suggestion.group_id
                                )?.name ?? "Group"}
                              </span>
                            ) : !suggestion.group_id && options.groupId ? (
                              <span className="block text-muted-foreground text-xs">
                                Direct
                              </span>
                            ) : null}
                          </span>
                          <ArrowRight className="size-4 text-muted-foreground" />
                        </button>
                      )
                    })}
                    <button
                      className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm transition-colors hover:bg-muted disabled:pointer-events-none disabled:opacity-50"
                      disabled={!setupReady || saving}
                      onClick={startManual}
                      type="button"
                    >
                      <Plus className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 font-medium">
                        Other payment
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </div>
                ) : rowsPending ? (
                  <div className="space-y-2">
                    <Skeleton className="h-12 w-full rounded-md" />
                    <Skeleton className="h-12 w-full rounded-md" />
                  </div>
                ) : null}
              </div>
            ) : null}

            {!editing && formVisible && (selected !== null || manual) ? (
              <button
                className="min-h-11 text-primary text-sm underline-offset-4 hover:underline"
                onClick={changeSuggestion}
                type="button"
              >
                Change suggestion
              </button>
            ) : null}

            {formVisible && identityBlocked ? (
              meQuery.isError ? (
                <div>
                  <SetupError
                    message={paymentAccountError}
                    onRetry={retrySetup}
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <Skeleton className="h-11 w-full rounded-md" />
                  <Skeleton className="h-11 w-full rounded-md" />
                </div>
              )
            ) : null}

            {formVisible && !identityBlocked && editParticipantsError ? (
              <div>
                <SetupError
                  message={editParticipantsError}
                  onRetry={retryParticipants}
                />
              </div>
            ) : null}

            {formVisible && !identityBlocked ? (
              <div className="space-y-3 border-border border-t pt-4">
                {thirdPartyMode ? (
                  <div className="grid grid-cols-2 items-end gap-2">
                    <PersonSelect
                      disabled={saving}
                      disabledId={toId}
                      label="From"
                      meId={meId}
                      onChange={setFromId}
                      people={manualPeople}
                      value={fromId}
                    />
                    <PersonSelect
                      disabled={saving}
                      disabledId={fromId}
                      label="To"
                      meId={meId}
                      onChange={setToId}
                      people={manualPeople}
                      value={toId}
                    />
                  </div>
                ) : (
                  <>
                    <ToggleGroup
                      aria-label="Who paid"
                      className="w-full"
                      disabled={saving}
                      onValueChange={(value) => {
                        const next = value[0]
                        if (next) {
                          setDirection(next === "paid")
                        }
                      }}
                      value={[iPaid ? "paid" : "paidMe"]}
                    >
                      <ToggleGroupItem
                        className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-2 py-1 text-center font-normal"
                        value="paid"
                      >
                        I paid {otherName ?? "them"}
                      </ToggleGroupItem>
                      <ToggleGroupItem
                        className="h-auto min-h-11 min-w-0 flex-1 whitespace-normal px-2 py-1 text-center font-normal"
                        value="paidMe"
                      >
                        {otherName ?? "They"} paid me
                      </ToggleGroupItem>
                    </ToggleGroup>
                    {personPickerVisible ? (
                      <PersonSelect
                        disabled={saving}
                        disabledId={meId}
                        label={iPaid ? "Who you paid" : "Who paid you"}
                        meId={meId}
                        onChange={setOtherId}
                        people={manualPeople}
                        value={otherId}
                      />
                    ) : null}
                    {balanceDebt && balanceLine && otherPerson ? (
                      <div className="flex items-center gap-2.5">
                        <PersonAvatar
                          id={otherPerson.id}
                          isPlaceholder={otherPerson.is_placeholder}
                          name={otherPerson.name}
                          size="sm"
                        />
                        <span className="min-w-0 flex-1 text-sm">
                          {balanceLine.beforeName ? (
                            <>{balanceLine.beforeName} </>
                          ) : null}
                          <span className="font-medium">
                            {displayName(otherPerson, meId)}
                          </span>
                          {balanceLine.afterName ? (
                            <> {balanceLine.afterName} </>
                          ) : (
                            " "
                          )}
                          <Money
                            amountMinor={balanceDebt.amount_minor}
                            className="font-medium"
                            currency={balanceDebt.currency}
                            tone={balanceLine.iOwe ? "owe" : "owed"}
                          />
                        </span>
                        {canUseBalance &&
                        !(
                          amountResult.ok &&
                          amountResult.amountMinor ===
                            balanceDebt.amount_minor &&
                          currency === balanceDebt.currency
                        ) ? (
                          <button
                            className="inline-flex min-h-11 shrink-0 items-center gap-1 text-primary text-sm underline underline-offset-2 hover:text-foreground"
                            disabled={saving}
                            onClick={() =>
                              setAmount(
                                fromMinor(
                                  balanceDebt.amount_minor,
                                  balanceDebt.currency
                                )
                              )
                            }
                            type="button"
                          >
                            Use
                            <span className="font-mono">
                              {formatMoney(
                                balanceDebt.amount_minor,
                                balanceDebt.currency
                              )}
                            </span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )}

                {manual && !selected && !editing && paymentGroupId !== null ? (
                  <button
                    aria-pressed={thirdParty}
                    className="inline-flex min-h-11 items-center self-start text-primary text-xs underline underline-offset-2 hover:text-foreground"
                    disabled={saving}
                    onClick={toggleThirdParty}
                    type="button"
                  >
                    {thirdParty ? "Back to my payment" : "Someone else paid"}
                  </button>
                ) : null}

                <div className="grid grid-cols-[1fr_7rem] items-end gap-2">
                  <div className="block min-w-0 space-y-1">
                    <span className="block text-muted-foreground text-xs">
                      Amount
                    </span>
                    <div className="relative">
                      <span
                        aria-hidden
                        className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-muted-foreground text-sm"
                      >
                        {currencySymbol(currency)}
                      </span>
                      <Input
                        aria-label="Amount"
                        className={cn(
                          "h-10 font-mono",
                          currencySymbol(currency).length > 2 ? "pl-12" : "pl-8"
                        )}
                        disabled={saving}
                        inputMode="decimal"
                        onChange={(event) => setAmount(event.target.value)}
                        placeholder="0.00"
                        value={amount}
                      />
                    </div>
                  </div>
                  <select
                    aria-label="Currency"
                    className={cn(nativeControlClassName, "font-mono")}
                    disabled={saving}
                    onChange={(event) => setCurrency(event.target.value)}
                    value={currency}
                  >
                    {CURRENCY_OPTIONS.map((option) => (
                      <option key={option.code} value={option.code}>
                        {option.code}
                      </option>
                    ))}
                  </select>
                </div>
                {amountCheckMessage ? (
                  <p
                    className="text-destructive text-xs"
                    id="settle-up-validation"
                    role="status"
                  >
                    {amountCheckMessage}
                  </p>
                ) : null}
                {showEvaluated && amountResult.ok ? (
                  <p className="text-muted-foreground text-xs">
                    = {formatMoney(amountResult.amountMinor, currency)}
                  </p>
                ) : null}
                {warnings.amount ? (
                  <PaymentWarning>{warnings.amount}</PaymentWarning>
                ) : null}
                {warnings.reverse ? (
                  <PaymentWarning>{warnings.reverse}</PaymentWarning>
                ) : null}

                <div className="space-y-1">
                  <label
                    className="block text-muted-foreground text-xs"
                    htmlFor="settle-up-date"
                  >
                    Date
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      className="min-h-11 sm:h-8"
                      disabled={saving}
                      onClick={() => setDate(today)}
                      size="sm"
                      type="button"
                      variant={date === today ? "secondary" : "ghost"}
                    >
                      Today
                    </Button>
                    <Button
                      className="min-h-11 sm:h-8"
                      disabled={saving}
                      onClick={() => setDate(offsetDateISO(-1))}
                      size="sm"
                      type="button"
                      variant={
                        date === offsetDateISO(-1) ? "secondary" : "ghost"
                      }
                    >
                      Yesterday
                    </Button>
                  </div>
                  <label
                    className={cn(
                      "relative inline-flex min-h-11 cursor-pointer items-center rounded-md border px-3 text-sm transition-colors sm:min-h-9",
                      date !== today && date !== offsetDateISO(-1)
                        ? "border-primary/40 bg-secondary text-secondary-foreground"
                        : "border-input bg-card text-foreground hover:bg-muted"
                    )}
                  >
                    {date !== today && date !== offsetDateISO(-1)
                      ? shortDateLabel(date)
                      : "Pick a date"}
                    <input
                      aria-label="Payment date"
                      className="absolute inset-0 size-full cursor-pointer opacity-0"
                      disabled={saving}
                      onChange={(event) => setDate(event.target.value)}
                      type="date"
                      value={
                        date !== today && date !== offsetDateISO(-1) ? date : ""
                      }
                    />
                  </label>
                  {warnings.date ? (
                    <PaymentWarning>{warnings.date}</PaymentWarning>
                  ) : null}
                </div>

                <Input
                  aria-label="Note"
                  className="h-10"
                  disabled={saving}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Note (optional)"
                  value={notes}
                />
                {error ? (
                  <p className="text-destructive text-xs">{error}</p>
                ) : null}
              </div>
            ) : null}
          </div>

          <DialogFooter
            className="shrink-0 flex-col items-stretch gap-2 border-border border-t px-5 py-3 sm:flex-row sm:flex-wrap sm:justify-end"
            ref={footerRef}
          >
            {showConfirmation ? (
              <div
                className="w-full space-y-1 text-left text-sm [overflow-wrap:anywhere]"
                id="settle-up-confirmation"
              >
                <p>
                  {groupName ??
                    (paymentGroupId === null ? "Direct payment" : "Group")}
                  {" · "}
                  From {payerName} to {recipientName}
                  {editing ? (
                    <> · {formatMoney(check.body.amount_minor, currency)}</>
                  ) : null}
                </p>
                {projection ? (
                  <p className="text-muted-foreground">
                    {projection.prefix}
                    {projection.amount}
                    {projection.suffix}
                  </p>
                ) : null}
              </div>
            ) : null}
            {formVisible && !check.ok && amountCheckMessage === null ? (
              <p
                className="w-full text-left text-muted-foreground text-sm"
                id="settle-up-validation"
                role="status"
              >
                {check.message}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                disabled={saving}
                onClick={attemptClose}
                type="button"
                variant="outline"
              >
                Cancel
              </Button>
              {formVisible ? (
                <Button
                  aria-describedby={
                    check.ok
                      ? showConfirmation
                        ? "settle-up-confirmation"
                        : undefined
                      : "settle-up-validation"
                  }
                  className="h-auto min-h-11 max-w-full flex-wrap gap-x-1 gap-y-0 whitespace-normal py-2"
                  disabled={saving || !canSubmit || identityBlocked}
                  onClick={save}
                  type="button"
                >
                  {saving ? <Loader2 className="animate-spin" /> : null}
                  {editing ? (
                    "Save payment"
                  ) : check.ok && amountResult.ok ? (
                    <>
                      Record{" "}
                      <span className="font-mono">
                        {formatMoney(amountResult.amountMinor, currency)}
                      </span>{" "}
                      payment
                    </>
                  ) : (
                    "Record payment"
                  )}
                </Button>
              ) : null}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {open && (dirty || saving) ? (
        <PaymentDraftGuard
          onClose={onClose}
          onDismiss={() => setPending(null)}
          pending={pending}
          saving={saving}
        />
      ) : null}
    </>
  )
}

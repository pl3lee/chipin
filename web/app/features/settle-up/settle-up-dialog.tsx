import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { todayISO } from "@chipin/core/date"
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
  paymentForm,
  paymentParties,
  paymentPeople,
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
import { ArrowRight, Loader2, TriangleAlert } from "lucide-react"
import { type ReactNode, useMemo, useState } from "react"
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
import { Skeleton } from "~/components/ui/skeleton"
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group"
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
        className="h-10 w-full rounded-md border border-input bg-card px-2 text-sm"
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

export function SettleUpDialog({
  onClose,
  open,
  options,
}: SettleUpDialogProps) {
  const queryClient = useQueryClient()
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
  // One complete draft with the baseline it is compared against, so a
  // replacement commits both at once.
  const [state, setState] = useState<DraftCommit>(() =>
    editing
      ? editDraft(editing, options.groupId ?? null)
      : blankDraft({ groupId: options.groupId ?? null, today })
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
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
  const manualPeople = useMemo(
    () =>
      paymentPeople({
        me: me ?? null,
        payment: editing,
        people:
          paymentGroupId === null ? friends : (contextGroup?.members ?? []),
      }),
    [contextGroup, editing, friends, me, paymentGroupId]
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
  // An edit cannot tell a personal payment from someone else's until my
  // identity lands, so it waits rather than showing the wrong switch.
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
  const participantsName =
    paymentGroupId === null ? "your friends" : "this group's members"
  const participantsError =
    paymentGroupId === null ? friendsQuery.error : groupsQuery.error
  const editParticipantsError =
    editing !== null && meId !== "" && participantsError !== null
      ? `ChipIn couldn't load ${participantsName}. Try again.`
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
  // Rows need my identity first: without it every row would read "owes you".
  const rowsReady = meId !== "" && suggestionsQuery.isSuccess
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

  const attemptClose = () => {
    if (saving) {
      return
    }
    if (dirty) {
      setPending(() => onClose)
      setDiscardOpen(true)
      return
    }
    onClose()
  }

  const runOrAsk = (action: () => void) => {
    if (saving) {
      return
    }
    if (dirty) {
      setPending(() => action)
      setDiscardOpen(true)
      return
    }
    action()
  }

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

  const startManual = () => {
    runOrAsk(() => {
      const manualGroupId = options.groupId ?? null
      const manualGroup = groups.find((group) => group.id === manualGroupId)
      setManual(true)
      setSelected(null)
      setThirdParty(false)
      setPersonal(null)
      setDirectionPicked(false)
      setState(
        manualDraft({
          groupCurrency: manualGroup?.default_currency,
          groupId: manualGroupId,
          meId,
          myCurrency: me?.default_currency,
          personId: options.personId ?? null,
          suggestions,
          today,
        })
      )
      setError(null)
    })
  }

  const check = validatePaymentDraft(draft, paymentGroupId, meId || undefined)
  const canSubmit = formVisible && check.ok

  const save = async () => {
    if (!check.ok) {
      setError(check.message)
      return
    }

    setSaving(true)
    setError(null)
    const body = check.body

    try {
      const response = editing
        ? await updatePayment.mutateAsync({
            data: body,
            expenseId: editing.id,
          })
        : await createPayment.mutateAsync({ data: body })
      if (!successData(response.data)) {
        throw new Error("ChipIn couldn't record that payment.")
      }

      void queryClient.invalidateQueries()
      const paidGroup = groups.find((group) => group.id === paymentGroupId)
      showRecordedToast(
        editing
          ? null
          : recordedForPayment({
              currency: body.currency,
              group: paidGroup
                ? {
                    name: paidGroup.name,
                    simplified: paidGroup.simplify_debts === true,
                  }
                : null,
              groupId: paymentGroupId,
              iPaid,
              meId,
              otherId,
              otherName: otherName ?? "",
              paymentMinor: body.amount_minor,
              personal: meInvolved,
              suggestions: suggestionsQuery.isSuccess ? suggestions : null,
            })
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
          className="ph-no-capture flex max-h-[min(92svh,760px)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0 max-sm:h-svh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
          onKeyDown={stopHotkeyPropagation}
        >
          <DialogHeader className="shrink-0 border-border border-b px-5 py-4">
            <DialogTitle>{editing ? "Edit payment" : "Settle up"}</DialogTitle>
            {contextGroup ? (
              <DialogDescription className="truncate">
                {contextGroup.name}
              </DialogDescription>
            ) : null}
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {!editing ? (
              <div className="space-y-2">
                {setupError ? (
                  <SetupError
                    message="ChipIn couldn't load your balances. Try again."
                    onRetry={retrySetup}
                  />
                ) : null}
                {rowsReady ? (
                  visibleSuggestions.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      Nothing outstanding right now.
                    </p>
                  ) : (
                    visibleSuggestions.map((suggestion) => {
                      const line = suggestionLine(suggestion, me?.id ?? "")
                      const active = isSelected(suggestion)
                      return (
                        <button
                          aria-pressed={active}
                          disabled={saving}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-lg border border-border px-3 py-2 text-left text-sm transition-colors hover:bg-muted",
                            active && "border-primary/40 bg-accent/50"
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
                            <span className="block text-muted-foreground text-xs">
                              {suggestion.group_id
                                ? (groups.find(
                                    (group) => group.id === suggestion.group_id
                                  )?.name ?? "Group")
                                : "Direct"}
                            </span>
                          </span>
                          <ArrowRight className="size-4 text-muted-foreground" />
                        </button>
                      )
                    })
                  )
                ) : (
                  <div className="space-y-2">
                    <Skeleton className="h-12 w-full rounded-md" />
                    <Skeleton className="h-12 w-full rounded-md" />
                  </div>
                )}
                <Button
                  disabled={!setupReady || saving}
                  onClick={startManual}
                  size="sm"
                  type="button"
                  variant={manual ? "secondary" : "ghost"}
                >
                  Other payment
                </Button>
              </div>
            ) : null}

            {formVisible && identityBlocked ? (
              meQuery.isError ? (
                <div className="border-border border-t pt-4">
                  <SetupError
                    message="ChipIn couldn't load your balances. Try again."
                    onRetry={retrySetup}
                  />
                </div>
              ) : (
                <div className="space-y-2 border-border border-t pt-4">
                  <Skeleton className="h-11 w-full rounded-md" />
                  <Skeleton className="h-11 w-full rounded-md" />
                </div>
              )
            ) : null}

            {formVisible && !identityBlocked && editParticipantsError ? (
              <div className="border-border border-t pt-4">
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
                        className="h-9 flex-1 px-2 font-normal"
                        value="paid"
                      >
                        I paid {otherName ?? "them"}
                      </ToggleGroupItem>
                      <ToggleGroupItem
                        className="h-9 flex-1 px-2 font-normal"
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
                        {canUseBalance ? (
                          <button
                            className="inline-flex min-h-11 shrink-0 items-center text-primary text-sm underline underline-offset-2 hover:text-foreground"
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
                            Use{" "}
                            {formatMoney(
                              balanceDebt.amount_minor,
                              balanceDebt.currency
                            )}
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
                      {amount === "" ? null : (
                        <span
                          aria-hidden
                          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 font-mono text-muted-foreground text-sm"
                        >
                          {currencySymbol(currency)}
                        </span>
                      )}
                      <Input
                        aria-label="Amount"
                        className={cn(
                          "h-10 font-mono",
                          amount !== "" &&
                            (currencySymbol(currency).length > 2
                              ? "pl-12"
                              : "pl-8")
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
                    className="h-10 w-full rounded-md border border-input bg-card px-2 font-mono text-sm"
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
                  <div className="flex flex-wrap items-center gap-1">
                    <input
                      aria-label="Payment date"
                      className="h-10 min-w-0 flex-1 basis-36 appearance-none rounded-md border border-input bg-card px-2 text-sm"
                      disabled={saving}
                      id="settle-up-date"
                      onChange={(event) => setDate(event.target.value)}
                      type="date"
                      value={date}
                    />
                    <div className="flex shrink-0 gap-1">
                      <Button
                        disabled={saving}
                        onClick={() => setDate(today)}
                        size="xs"
                        type="button"
                        variant={date === today ? "secondary" : "ghost"}
                      >
                        Today
                      </Button>
                      <Button
                        disabled={saving}
                        onClick={() => setDate(offsetDateISO(-1))}
                        size="xs"
                        type="button"
                        variant={
                          date === offsetDateISO(-1) ? "secondary" : "ghost"
                        }
                      >
                        Yesterday
                      </Button>
                    </div>
                  </div>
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

          <DialogFooter className="shrink-0 flex-col items-stretch gap-2 border-border border-t px-5 py-3 sm:flex-row sm:flex-wrap sm:justify-end">
            <div className="flex justify-end gap-2">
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
                    check.ok ? undefined : "settle-up-validation"
                  }
                  disabled={saving || !canSubmit || identityBlocked}
                  onClick={save}
                  type="button"
                >
                  {saving ? <Loader2 className="animate-spin" /> : null}
                  {editing
                    ? "Save payment"
                    : check.ok && amountResult.ok
                      ? `Record ${formatMoney(amountResult.amountMinor, currency)} payment`
                      : "Record payment"}
                </Button>
              ) : null}
            </div>
            {formVisible && !check.ok ? (
              <p
                className="w-full text-center text-muted-foreground text-sm"
                id="settle-up-validation"
                role="status"
              >
                {check.message}
              </p>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog onOpenChange={setDiscardOpen} open={discardOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this payment?</AlertDialogTitle>
            <AlertDialogDescription>
              The amount and note you entered will not be saved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPending(null)}>
              Keep editing
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                const action = pending
                setDiscardOpen(false)
                setPending(null)
                action?.()
              }}
            >
              Discard
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

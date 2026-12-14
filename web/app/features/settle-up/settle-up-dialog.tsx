import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import type { Person, SuggestionBody } from "@chipin/core/generated/model"
import {
  currencySymbol,
  DEFAULT_CURRENCY,
  formatMoney,
  fromMinor,
} from "@chipin/core/money"
import {
  draftKey,
  isDraftDirty,
  type PaymentDraft,
  paymentCurrency,
  paymentForm,
  paymentPeople,
  pickedPerson,
  recordedForPayment,
  suggestionLine,
  suggestionsForPerson,
  swappedSides,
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
  const [initial] = useState<{
    draft: PaymentDraft
    groupId: string | null
  }>(() => ({
    draft: {
      amount: editing ? fromMinor(editing.total_minor, editing.currency) : "",
      currency: editing?.currency ?? DEFAULT_CURRENCY,
      date: editing?.date ?? todayISO(),
      fromId: editing?.payers?.[0]?.person.id ?? "",
      notes: editing?.notes ?? "",
      toId: editing?.shares?.[0]?.person.id ?? "",
    },
    groupId: editing?.group_id ?? options.groupId ?? null,
  }))
  const [fromId, setFromId] = useState(initial.draft.fromId)
  const [toId, setToId] = useState(initial.draft.toId)
  const [amount, setAmount] = useState(initial.draft.amount)
  const [currency, setCurrency] = useState(initial.draft.currency)
  const [date, setDate] = useState(initial.draft.date)
  const [notes, setNotes] = useState(initial.draft.notes)
  const [paymentGroupId, setPaymentGroupId] = useState<string | null>(
    initial.groupId
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [snapshot, setSnapshot] = useState<string | null>(() =>
    editing ? draftKey(initial.draft, initial.groupId) : null
  )
  const [discardOpen, setDiscardOpen] = useState(false)
  const [pending, setPending] = useState<(() => void) | null>(null)
  const [directionPicked, setDirectionPicked] = useState(false)
  const [thirdParty, setThirdParty] = useState(false)

  const createPayment = usePostV1Payments()
  const updatePayment = usePutV1PaymentsByExpenseId()

  const contextGroup = groups.find((group) => group.id === paymentGroupId)
  const manualPeople = useMemo(
    () =>
      paymentPeople({
        me: me ?? null,
        payment: editing,
        people: contextGroup ? (contextGroup.members ?? []) : friends,
      }),
    [contextGroup, editing, friends, me]
  )

  const effectiveCurrency = currency
  const amountResult = evaluateAmountExpression(amount, effectiveCurrency)
  const showEvaluated = EXPRESSION_PATTERN.test(amount)
  const meId = me?.id ?? ""
  const form = paymentForm({
    draft: { amount, currency, date, fromId, notes, toId },
    editing: editing !== null,
    groupId: paymentGroupId,
    manual,
    meId,
    people: manualPeople,
    selected,
    suggestions,
    today,
  })
  const {
    balance: balanceDebt,
    balanceLine,
    iPaid,
    meInvolved,
    otherId,
    otherName,
    otherPerson,
    warnings,
  } = form
  const setupReady =
    meId !== "" &&
    suggestionsQuery.isSuccess &&
    (options.groupId === undefined || groupsQuery.isSuccess)

  const setOtherId = (personId: string) => {
    const sides = pickedPerson({
      directionPicked,
      draft: { amount, currency, date, fromId, notes, toId },
      groupId: paymentGroupId,
      meId,
      personId,
      suggestions,
    })
    setFromId(sides.fromId)
    setToId(sides.toId)
  }

  const toggleThirdParty = () => {
    if (!thirdParty) {
      setThirdParty(true)
      return
    }
    setThirdParty(false)
    setDirectionPicked(false)
    setOtherId(otherId)
  }

  const setDirection = (nextIpaid: boolean) => {
    if (!meInvolved || nextIpaid === iPaid) {
      return
    }
    setDirectionPicked(true)
    const sides = swappedSides({ amount, currency, date, fromId, notes, toId })
    setFromId(sides.fromId)
    setToId(sides.toId)
  }

  const draft: PaymentDraft = {
    amount,
    currency,
    date,
    fromId,
    notes,
    toId,
  }
  const dirty = isDraftDirty(snapshot, draft, paymentGroupId)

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
      const nextGroupId = suggestion.group_id ?? options.groupId ?? null
      const fields: PaymentDraft = {
        amount: fromMinor(suggestion.amount_minor, suggestion.currency),
        currency: suggestion.currency,
        date: today,
        fromId: suggestion.from.id,
        notes: "",
        toId: suggestion.to.id,
      }
      setSelected(suggestion)
      setManual(false)
      setThirdParty(false)
      setDirectionPicked(false)
      setFromId(fields.fromId)
      setToId(fields.toId)
      setCurrency(fields.currency)
      setAmount(fields.amount)
      setDate(fields.date)
      setNotes(fields.notes)
      setPaymentGroupId(nextGroupId)
      setSnapshot(draftKey(fields, nextGroupId))
      setError(null)
    })
  }

  const startManual = () => {
    runOrAsk(() => {
      const manualGroupId = options.groupId ?? null
      const manualGroup = groups.find((group) => group.id === manualGroupId)
      const personId = options.personId ?? ""
      const manualCurrency = paymentCurrency(
        manualGroup?.default_currency,
        me?.default_currency
      )
      const sides = pickedPerson({
        directionPicked: false,
        draft: {
          amount: "",
          currency: manualCurrency,
          date: today,
          fromId: "",
          notes: "",
          toId: "",
        },
        groupId: manualGroupId,
        meId,
        personId,
        suggestions,
      })
      const fields: PaymentDraft = {
        amount: "",
        currency: manualCurrency,
        date: today,
        fromId: sides.fromId,
        notes: "",
        toId: sides.toId,
      }
      setManual(true)
      setSelected(null)
      setThirdParty(false)
      setDirectionPicked(false)
      setFromId(fields.fromId)
      setToId(fields.toId)
      setCurrency(fields.currency)
      setAmount(fields.amount)
      setDate(fields.date)
      setNotes(fields.notes)
      setPaymentGroupId(manualGroupId)
      setSnapshot(draftKey(fields, manualGroupId))
      setError(null)
    })
  }

  const check = validatePaymentDraft(
    { amount, currency: effectiveCurrency, date, fromId, notes, toId },
    paymentGroupId,
    meId || undefined
  )
  const formVisible = Boolean(editing) || manual || selected !== null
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
                {suggestionsQuery.isLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-12 w-full rounded-md" />
                    <Skeleton className="h-12 w-full rounded-md" />
                  </div>
                ) : suggestionsQuery.isError ? (
                  <div className="space-y-2">
                    <p className="text-muted-foreground text-sm">
                      ChipIn couldn't load the balances. Try again.
                    </p>
                    <Button
                      onClick={() => void suggestionsQuery.refetch()}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      Try again
                    </Button>
                  </div>
                ) : visibleSuggestions.length === 0 ? (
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

            {formVisible ? (
              <div className="space-y-3 border-border border-t pt-4">
                {form.editingForeign || thirdParty ? (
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
                    {!selected && !options.personId && (manual || editing) ? (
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
                        <button
                          className="shrink-0 text-primary text-sm underline underline-offset-2 hover:text-foreground"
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
                      </div>
                    ) : null}
                  </>
                )}

                {manual && !selected && !editing && paymentGroupId !== null ? (
                  <button
                    className="text-primary text-xs underline underline-offset-2 hover:text-foreground"
                    disabled={saving}
                    onClick={toggleThirdParty}
                    type="button"
                  >
                    {thirdParty
                      ? "Paid between me and them"
                      : "Someone else paid"}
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
                          {currencySymbol(effectiveCurrency)}
                        </span>
                      )}
                      <Input
                        aria-label="Amount"
                        className={cn(
                          "h-10 font-mono",
                          amount !== "" &&
                            (currencySymbol(effectiveCurrency).length > 2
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
                    value={effectiveCurrency}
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
                    = {formatMoney(amountResult.amountMinor, effectiveCurrency)}
                  </p>
                ) : null}
                {warnings.amount ? (
                  <PaymentWarning>{warnings.amount}</PaymentWarning>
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
                  disabled={saving || !canSubmit}
                  onClick={save}
                  type="button"
                >
                  {saving ? <Loader2 className="animate-spin" /> : null}
                  {editing
                    ? "Save payment"
                    : check.ok && amountResult.ok
                      ? `Record ${formatMoney(amountResult.amountMinor, effectiveCurrency)} payment`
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

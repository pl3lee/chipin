import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import type { Person, SuggestionBody } from "@chipin/core/generated/model"
import { currencySymbol, formatMoney, fromMinor } from "@chipin/core/money"
import {
  debtForPair,
  pairBalanceMinor,
  paymentPeople,
  paymentWarnings,
  recordedPaymentLine,
  settlingDirection,
  suggestionLine,
  validatePaymentDraft,
} from "@chipin/core/payment-draft"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Check, Loader2, TriangleAlert } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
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
import type { SettleUpOpenOptions } from "./settle-up-context"

export type SettleUpDialogProps = {
  onClose: () => void
  open: boolean
  options: SettleUpOpenOptions
}

const EXPRESSION_PATTERN = /[+\-*/()]/

type PickerRowProps = {
  people: Person[]
  disabledId?: string
  label: string
  meId: string
  onChange: (personId: string) => void
  value: string
}

function PersonSelect({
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
    {
      group_id: options.groupId,
      person_id: options.personId,
    },
    { query: { enabled: open && !editing } }
  )

  const me = successData(meQuery.data?.data)
  const friends = successData(friendsQuery.data?.data)?.friends ?? []
  const groups = successData(groupsQuery.data?.data)?.groups ?? []
  const suggestions =
    successData(suggestionsQuery.data?.data)?.suggestions ?? []
  const [today] = useState(() => todayISO())
  const [manual, setManual] = useState(false)
  const [selected, setSelected] = useState<SuggestionBody | null>(null)
  const [fromId, setFromId] = useState(editing?.payers?.[0]?.person.id ?? "")
  const [toId, setToId] = useState(editing?.shares?.[0]?.person.id ?? "")
  const [amount, setAmount] = useState(
    editing ? fromMinor(editing.total_minor, editing.currency) : ""
  )
  const [currency, setCurrency] = useState(editing?.currency ?? "USD")
  const [date, setDate] = useState(editing?.date ?? today)
  const [notes, setNotes] = useState(editing?.notes ?? "")
  const [paymentGroupId, setPaymentGroupId] = useState<string | null>(
    editing?.group_id ?? options.groupId ?? null
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [snapshot, setSnapshot] = useState<string | null>(() =>
    editing
      ? JSON.stringify({
          amount,
          currency,
          date,
          fromId,
          notes,
          paymentGroupId,
          toId,
        })
      : null
  )
  const [discardOpen, setDiscardOpen] = useState(false)
  const [directionPicked, setDirectionPicked] = useState(false)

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
  const editingForeign = Boolean(
    editing &&
      meId !== "" &&
      editing.payers?.[0]?.person.id !== meId &&
      editing.shares?.[0]?.person.id !== meId
  )
  const meInvolved =
    !editingForeign && meId !== "" && (fromId === meId || toId === meId)
  const iPaid = meInvolved ? fromId === meId : true
  const otherId = meInvolved ? (iPaid ? toId : fromId) : ""
  const fromSuggestions =
    suggestions.find((suggestion) => suggestion.from.id === otherId)?.from ??
    suggestions.find((suggestion) => suggestion.to.id === otherId)?.to
  const otherPerson =
    manualPeople.find((person) => person.id === otherId) ??
    (selected?.from.id === otherId
      ? selected.from
      : selected?.to.id === otherId
        ? selected.to
        : undefined) ??
    fromSuggestions ??
    null
  const otherName = otherPerson ? displayName(otherPerson, meId) : null
  const balanceDebt =
    meInvolved && otherId !== ""
      ? debtForPair(
          suggestions,
          meId,
          otherId,
          effectiveCurrency,
          paymentGroupId
        )
      : null
  const balanceLine = balanceDebt ? suggestionLine(balanceDebt, meId) : null
  const settlesDebt = Boolean(
    balanceDebt &&
      ((iPaid && balanceDebt.from.id === meId) ||
        (!iPaid && balanceDebt.to.id === meId))
  )
  const warnings = paymentWarnings({
    amountMinor: amountResult.ok ? amountResult.amountMinor : null,
    currency: effectiveCurrency,
    date,
    expectedMinor: settlesDebt && balanceDebt ? balanceDebt.amount_minor : null,
    otherName: otherName ?? "",
    owedByMe: iPaid,
    today,
  })
  const overWarnings = warnings.filter(
    (warning) => warning !== "This date is in the future."
  )
  const futureWarning = warnings.includes("This date is in the future.")
    ? "This date is in the future."
    : null

  const setOtherId = (id: string) => {
    if (!directionPicked && meId !== "") {
      const debt = debtForPair(
        suggestions,
        meId,
        id,
        effectiveCurrency,
        paymentGroupId
      )
      const nextIpaid = settlingDirection(debt, meId)
      setFromId(nextIpaid ? meId : id)
      setToId(nextIpaid ? id : meId)
      return
    }
    if (iPaid) {
      setToId(id)
    } else {
      setFromId(id)
    }
  }

  const setDirection = (nextIpaid: boolean) => {
    if (!meInvolved || nextIpaid === iPaid) {
      return
    }
    setDirectionPicked(true)
    setFromId(toId)
    setToId(fromId)
  }

  const draftKey = JSON.stringify({
    amount,
    currency: effectiveCurrency,
    date,
    fromId,
    notes,
    paymentGroupId,
    toId,
  })
  const dirty = snapshot !== null && draftKey !== snapshot

  const attemptClose = () => {
    if (dirty) {
      setDiscardOpen(true)
      return
    }
    onClose()
  }

  const applySuggestion = (suggestion: SuggestionBody) => {
    const nextGroupId = suggestion.group_id ?? options.groupId ?? null
    const fields = {
      amount: fromMinor(suggestion.amount_minor, suggestion.currency),
      currency: suggestion.currency,
      date,
      fromId: suggestion.from.id,
      notes,
      paymentGroupId: nextGroupId,
      toId: suggestion.to.id,
    }
    setSelected(suggestion)
    setManual(false)
    setDirectionPicked(false)
    setFromId(suggestion.from.id)
    setToId(suggestion.to.id)
    setCurrency(suggestion.currency)
    setAmount(fields.amount)
    setPaymentGroupId(nextGroupId)
    setSnapshot(JSON.stringify(fields))
    setError(null)
  }

  const startManual = () => {
    const manualGroupId = options.groupId ?? null
    const manualGroup = groups.find((group) => group.id === manualGroupId)
    const personId = options.personId ?? ""
    const manualCurrency =
      manualGroup?.default_currency ?? me?.default_currency ?? "USD"
    const nextIpaid = settlingDirection(
      personId !== "" && meId !== ""
        ? debtForPair(
            suggestions,
            meId,
            personId,
            manualCurrency,
            manualGroupId
          )
        : null,
      meId
    )
    const fields = {
      amount: "",
      currency: manualCurrency,
      date,
      fromId: nextIpaid ? meId : personId,
      notes,
      paymentGroupId: manualGroupId,
      toId: nextIpaid ? personId : meId,
    }
    setManual(true)
    setSelected(null)
    setDirectionPicked(false)
    setFromId(fields.fromId)
    setToId(fields.toId)
    setCurrency(fields.currency)
    setAmount("")
    setPaymentGroupId(manualGroupId)
    setSnapshot(JSON.stringify(fields))
    setError(null)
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
      const line = editing
        ? null
        : recordedPaymentLine({
            balanceMinor: balanceDebt
              ? pairBalanceMinor(balanceDebt, meId)
              : null,
            currency: body.currency,
            iPaid,
            otherName: otherName ?? "",
            paymentMinor: body.amount_minor,
          })
      toast.success(
        <span>
          {line ? line.prefix : "Payment updated"}
          {line?.amount ? (
            <span className="font-mono tabular-nums">{line.amount}</span>
          ) : null}
          {line?.suffix ?? ""}
        </span>,
        {
          closeButton: false,
          icon: <Check className="size-4" style={{ color: "var(--owed)" }} />,
          style: {
            background: "var(--foreground)",
            border: "none",
            borderRadius: "10px",
            color: "var(--background)",
          },
        }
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
                ) : suggestions.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    Nothing outstanding right now.
                  </p>
                ) : (
                  suggestions.map((suggestion) => {
                    const line = suggestionLine(suggestion, me?.id ?? "")
                    const active =
                      selected?.from.id === suggestion.from.id &&
                      selected?.to.id === suggestion.to.id &&
                      selected?.currency === suggestion.currency &&
                      selected?.group_id === suggestion.group_id &&
                      selected?.amount_minor === suggestion.amount_minor
                    return (
                      <button
                        aria-pressed={active}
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
                {editingForeign ? (
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                    <PersonSelect
                      disabledId={toId}
                      label="From"
                      meId={meId}
                      onChange={setFromId}
                      people={manualPeople}
                      value={fromId}
                    />
                    <ArrowRight className="mb-2.5 size-4 text-muted-foreground" />
                    <PersonSelect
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
                    <fieldset className="grid grid-cols-2 gap-1 rounded-lg border border-input bg-muted/50 p-1">
                      <legend className="sr-only">Who paid</legend>
                      <button
                        aria-pressed={iPaid}
                        className={cn(
                          "h-9 rounded-md px-2 text-sm",
                          iPaid && "bg-card font-medium shadow-sm"
                        )}
                        onClick={() => setDirection(true)}
                        type="button"
                      >
                        I paid {otherName ?? "them"}
                      </button>
                      <button
                        aria-pressed={!iPaid}
                        className={cn(
                          "h-9 rounded-md px-2 text-sm",
                          !iPaid && "bg-card font-medium shadow-sm"
                        )}
                        onClick={() => setDirection(false)}
                        type="button"
                      >
                        {otherName ?? "They"} paid me
                      </button>
                    </fieldset>
                    {manual && !selected && !options.personId ? (
                      <PersonSelect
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
                {overWarnings.length > 0 ? (
                  <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 text-sm dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                    <div>
                      {overWarnings.map((warning) => (
                        <p key={warning}>{warning}</p>
                      ))}
                    </div>
                  </div>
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
                      id="settle-up-date"
                      onChange={(event) => setDate(event.target.value)}
                      type="date"
                      value={date}
                    />
                    <div className="flex shrink-0 gap-1">
                      <Button
                        onClick={() => setDate(today)}
                        size="xs"
                        type="button"
                        variant={date === today ? "secondary" : "ghost"}
                      >
                        Today
                      </Button>
                      <Button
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
                  {futureWarning ? (
                    <div className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900 text-sm dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
                      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                      <p>{futureWarning}</p>
                    </div>
                  ) : null}
                </div>

                <Input
                  aria-label="Note"
                  className="h-10"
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

          <DialogFooter className="shrink-0 flex-row flex-wrap justify-end border-border border-t px-5 py-3">
            {formVisible && !check.ok ? (
              <p
                className="w-full text-muted-foreground text-sm"
                id="settle-up-validation"
                role="status"
              >
                {check.message}
              </p>
            ) : null}
            <Button onClick={attemptClose} type="button" variant="outline">
              Cancel
            </Button>
            <Button
              aria-describedby={
                formVisible && !check.ok ? "settle-up-validation" : undefined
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
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => {
                setDiscardOpen(false)
                onClose()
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

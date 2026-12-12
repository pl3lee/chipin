import { evaluateAmountExpression } from "@chipin/core/amount-expression"
import { CURRENCY_OPTIONS } from "@chipin/core/currencies"
import { todayISO } from "@chipin/core/date"
import { offsetDateISO } from "@chipin/core/expense-editor"
import type { Person, SuggestionBody } from "@chipin/core/generated/model"
import { formatMoney, fromMinor } from "@chipin/core/money"
import { displayName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowRight, Loader2 } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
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
import { suggestionPhrase } from "./settle-up-suggestion"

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
    { include_archived: false },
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

  const createPayment = usePostV1Payments()
  const updatePayment = usePutV1PaymentsByExpenseId()

  const contextGroup = groups.find((group) => group.id === paymentGroupId)
  const manualPeople = useMemo(() => {
    const map = new Map<string, Person>()
    if (me) {
      map.set(me.id, me)
    }
    for (const person of contextGroup
      ? (contextGroup.members ?? [])
      : friends) {
      map.set(person.id, person)
    }
    return [...map.values()].sort((left, right) =>
      left.name.localeCompare(right.name)
    )
  }, [contextGroup, friends, me])

  const effectiveCurrency = currency
  const amountResult = evaluateAmountExpression(amount, effectiveCurrency)
  const showEvaluated = EXPRESSION_PATTERN.test(amount)
  const fullAmountPending =
    selected !== null &&
    !(
      amountResult.ok &&
      amountResult.amountMinor === selected.amount_minor &&
      effectiveCurrency === selected.currency
    )

  const applySuggestion = (suggestion: SuggestionBody) => {
    setSelected(suggestion)
    setManual(false)
    setFromId(suggestion.from.id)
    setToId(suggestion.to.id)
    setCurrency(suggestion.currency)
    setAmount(fromMinor(suggestion.amount_minor, suggestion.currency))
    setPaymentGroupId(suggestion.group_id ?? options.groupId ?? null)
    setError(null)
  }

  const startManual = () => {
    setManual(true)
    setSelected(null)
    setFromId(me?.id ?? "")
    setToId(options.personId ?? "")
    setCurrency(contextGroup?.default_currency ?? me?.default_currency ?? "USD")
    setAmount("")
    setError(null)
  }

  const formVisible = Boolean(editing) || manual || selected !== null
  const validationMessage = (() => {
    if (!fromId || !toId) {
      return "Choose who paid and who received the payment."
    }
    if (fromId === toId) {
      return "A payment needs two different people."
    }
    return amountResult.ok ? null : amountResult.error.message
  })()

  const save = async () => {
    if (!formVisible || validationMessage || !amountResult.ok) {
      return
    }

    setSaving(true)
    setError(null)
    const body = {
      amount_minor: amountResult.amountMinor,
      currency: effectiveCurrency,
      date,
      from_person_id: fromId,
      group_id: paymentGroupId ?? undefined,
      notes: notes.trim(),
      to_person_id: toId,
    }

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

      await queryClient.invalidateQueries()
      toast.success(editing ? "Payment updated" : "Payment recorded")
      onClose()
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setSaving(false)
    }
  }

  const suggestionLine = (suggestion: SuggestionBody) => {
    const phrase = suggestionPhrase(suggestion.from.id, me?.id ?? "")
    const other = phrase.iOwe ? suggestion.to : suggestion.from
    return {
      ...phrase,
      other,
    }
  }

  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      <DialogContent
        className="flex max-h-[min(92svh,760px)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0 max-sm:h-svh max-sm:max-h-none max-sm:w-full max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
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
                  const line = suggestionLine(suggestion)
                  const active =
                    selected?.from.id === suggestion.from.id &&
                    selected?.to.id === suggestion.to.id &&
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
                Record a manual payment
              </Button>
            </div>
          ) : null}

          {formVisible ? (
            <div className="space-y-3 border-border border-t pt-4">
              <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                <PersonSelect
                  disabledId={toId}
                  label="From"
                  meId={me?.id ?? ""}
                  onChange={setFromId}
                  people={
                    manual || editing
                      ? manualPeople
                      : [
                          ...(selected ? [selected.from] : []),
                          ...manualPeople.filter(
                            (person) => person.id !== selected?.from.id
                          ),
                        ]
                  }
                  value={fromId}
                />
                <ArrowRight className="mb-2.5 size-4 text-muted-foreground" />
                <PersonSelect
                  disabledId={fromId}
                  label="To"
                  meId={me?.id ?? ""}
                  onChange={setToId}
                  people={
                    manual || editing
                      ? manualPeople
                      : [
                          ...(selected ? [selected.to] : []),
                          ...manualPeople.filter(
                            (person) => person.id !== selected?.to.id
                          ),
                        ]
                  }
                  value={toId}
                />
              </div>

              <div className="grid grid-cols-[1fr_7rem] items-end gap-2">
                <div className="block min-w-0 space-y-1">
                  <span className="block text-muted-foreground text-xs">
                    Amount
                  </span>
                  <Input
                    aria-label="Amount"
                    className="h-10 font-mono"
                    inputMode="decimal"
                    onChange={(event) => setAmount(event.target.value)}
                    placeholder="0.00"
                    value={amount}
                  />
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
              {showEvaluated || fullAmountPending ? (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">
                    {showEvaluated && amountResult.ok
                      ? `= ${formatMoney(amountResult.amountMinor, effectiveCurrency)}`
                      : ""}
                  </span>
                  {fullAmountPending && selected ? (
                    <button
                      className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      onClick={() =>
                        setAmount(
                          fromMinor(selected.amount_minor, selected.currency)
                        )
                      }
                      type="button"
                    >
                      Use full{" "}
                      {formatMoney(selected.amount_minor, selected.currency)}
                    </button>
                  ) : null}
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
          {formVisible && validationMessage ? (
            <p
              className="w-full text-muted-foreground text-sm"
              id="settle-up-validation"
              role="status"
            >
              {validationMessage}
            </p>
          ) : null}
          <Button onClick={onClose} type="button" variant="outline">
            Cancel
          </Button>
          <Button
            aria-describedby={
              formVisible && validationMessage
                ? "settle-up-validation"
                : undefined
            }
            disabled={saving || !formVisible || validationMessage !== null}
            onClick={save}
            type="button"
          >
            {saving ? <Loader2 className="animate-spin" /> : null}
            {editing ? "Save payment" : "Record payment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

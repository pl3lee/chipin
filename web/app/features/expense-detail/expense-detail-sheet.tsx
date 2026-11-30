import { useQueryClient } from "@tanstack/react-query"
import {
  ChevronDown,
  FileText,
  Loader2,
  Pencil,
  Repeat,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react"
import { useMemo, useState } from "react"
import { useSearchParams } from "react-router"
import { toast } from "sonner"

import { CategoryIcon } from "~/components/category-icon"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import { Input } from "~/components/ui/input"
import { Separator } from "~/components/ui/separator"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { Skeleton } from "~/components/ui/skeleton"
import {
  convertedAtRates,
  ratesDateLabel,
} from "~/features/conversion/conversion"
import { ConversionDetail } from "~/features/conversion/conversion-detail"
import { useOptionalExpenseEditor } from "~/features/expense-editor/editor-context"
import { SPLIT_METHOD_SENTENCE } from "~/features/expense-editor/editor-state"
import { useOptionalSettleUp } from "~/features/settle-up/settle-up-context"
import {
  useDeleteV1ExpensesByExpenseId,
  useDeleteV1ExpensesByExpenseIdCommentsByCommentId,
  useDeleteV1RecurringByScheduleId,
  useGetV1ExpensesByExpenseId,
  useGetV1ExpensesByExpenseIdComments,
  useGetV1ExpensesByExpenseIdHistory,
  useGetV1Me,
  useGetV1Recurring,
  usePostV1ExpensesByExpenseIdComments,
  usePostV1ExpensesByExpenseIdRestore,
} from "~/generated/api/client"
import type {
  ActivityBody,
  CommentBody,
  Expense,
  Person,
} from "~/generated/api/model"
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"
import { displayName, midSentenceName } from "~/lib/person-name"
import { pluralize } from "~/lib/plural"
import { cn } from "~/lib/utils"

export function ExpenseDetailSheetHost() {
  const [searchParams, setSearchParams] = useSearchParams()
  const expenseId = searchParams.get("expense")

  const close = () => {
    const next = new URLSearchParams(searchParams)
    next.delete("expense")
    setSearchParams(next, { preventScrollReset: true, replace: true })
  }

  return (
    <ExpenseDetailSheet
      expenseId={expenseId}
      onClose={close}
      open={expenseId !== null}
    />
  )
}

const failureMessage = (error: unknown) =>
  error instanceof Error && error.message !== ""
    ? error.message
    : "Something went wrong. Please try again."

const formatDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (!match) {
    return value
  }
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
}

const formatTime = (value: string) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
  }).format(date)
}

const repeatLabel: Record<string, string> = {
  biweekly: "every two weeks",
  monthly: "monthly",
  weekly: "weekly",
  yearly: "yearly",
}

const activitySentence = (activity: ActivityBody, meId: string) => {
  const actor = displayName(activity.actor, meId, "Someone")
  const description = activity.payload?.expense_description
  switch (activity.kind) {
    case "expense_created":
      return `${actor} added ${description ?? "this expense"}`
    case "expense_updated": {
      const fields = activity.payload?.changed_fields ?? []
      return fields.length > 0
        ? `${actor} changed ${fields.join(", ")}`
        : `${actor} edited ${description ?? "this expense"}`
    }
    case "expense_deleted":
      return `${actor} deleted ${description ?? "this expense"}`
    case "expense_restored":
      return `${actor} restored ${description ?? "this expense"}`
    case "comment_added":
      return `${actor} commented`
    case "payment_recorded":
      return `${actor} recorded a payment`
    case "payment_updated":
      return `${actor} edited a payment`
    default:
      return `${actor} updated this entry`
  }
}

export type ExpenseDetailSheetProps = {
  expenseId: string | null
  onClose: () => void
  open: boolean
}

export function ExpenseDetailSheet({
  expenseId,
  onClose,
  open,
}: ExpenseDetailSheetProps) {
  const meQuery = useGetV1Me()
  const expenseQuery = useGetV1ExpensesByExpenseId(expenseId ?? "", {
    query: { enabled: open && expenseId !== null },
  })
  const expense = successData(expenseQuery.data?.data)
  const me = successData(meQuery.data?.data)

  const isLoading = open && expenseId !== null && expenseQuery.isLoading

  return (
    <Sheet onOpenChange={(next) => !next && onClose()} open={open}>
      <SheetContent
        className="overflow-hidden p-0 data-[side=right]:w-full sm:data-[side=right]:max-w-lg"
        onKeyDown={stopHotkeyPropagation}
        side="right"
      >
        {isLoading ? (
          <div className="space-y-4 p-5">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-10 w-40" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        ) : !expense ? (
          <div className="p-6">
            <SheetTitle>Expense not found</SheetTitle>
            <SheetDescription>
              It may have been removed, or you no longer have access.
            </SheetDescription>
            <Button className="mt-4" onClick={onClose} variant="outline">
              Close
            </Button>
          </div>
        ) : expense.kind === "conversion" && expense.conversion_id ? (
          <ConversionDetail
            conversionId={expense.conversion_id}
            meId={me?.id ?? ""}
            onClose={onClose}
          />
        ) : (
          <ExpenseDetail
            expense={expense}
            meId={me?.id ?? ""}
            onClose={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function ExpenseDetail({
  expense,
  meId,
  onClose,
}: {
  expense: Expense
  meId: string
  onClose: () => void
}) {
  const personName = (person: Person) => displayName(person, meId)
  const editor = useOptionalExpenseEditor()
  const settleUp = useOptionalSettleUp()
  const queryClient = useQueryClient()
  const [commentDraft, setCommentDraft] = useState("")
  const [showHistory, setShowHistory] = useState(false)
  const [optimisticComments, setOptimisticComments] = useState<CommentBody[]>(
    []
  )
  const commentsQuery = useGetV1ExpensesByExpenseIdComments(expense.id)
  const historyQuery = useGetV1ExpensesByExpenseIdHistory(expense.id)
  const recurringQuery = useGetV1Recurring()
  const addComment = usePostV1ExpensesByExpenseIdComments()
  const deleteComment = useDeleteV1ExpensesByExpenseIdCommentsByCommentId()
  const stopRecurring = useDeleteV1RecurringByScheduleId()
  const deleteExpense = useDeleteV1ExpensesByExpenseId()
  const restoreExpense = usePostV1ExpensesByExpenseIdRestore()

  const comments = useMemo(() => {
    const server = successData(commentsQuery.data?.data)?.comments ?? []
    return [...server, ...optimisticComments]
  }, [commentsQuery.data, optimisticComments])
  const history = successData(historyQuery.data?.data)?.activities ?? []
  const schedule = (
    successData(recurringQuery.data?.data)?.schedules ?? []
  ).find((candidate) => candidate.id === expense.recurring_schedule_id)
  const isPayment = expense.kind === "payment"
  const deleted = expense.deleted_at !== null

  const effect =
    expense.my_effect_minor > 0
      ? { label: "You lent", tone: "owed" as const }
      : expense.my_effect_minor < 0
        ? { label: "You borrowed", tone: "owe" as const }
        : null

  const submitComment = async () => {
    const body = commentDraft.trim()
    if (body === "") {
      return
    }
    setCommentDraft("")
    const temp: CommentBody = {
      author: {
        avatar_url: "",
        email: null,
        id: meId,
        is_deleted: false,
        is_placeholder: false,
        name: "You",
      },
      body,
      created_at: new Date().toISOString(),
      id: `optimistic-${Date.now()}`,
    }
    setOptimisticComments((current) => [...current, temp])
    try {
      await addComment.mutateAsync({ data: { body }, expenseId: expense.id })
      await queryClient.invalidateQueries()
      setOptimisticComments((current) =>
        current.filter((comment) => comment.id !== temp.id)
      )
    } catch (error) {
      setOptimisticComments((current) =>
        current.filter((comment) => comment.id !== temp.id)
      )
      setCommentDraft(body)
      toast.error(failureMessage(error))
    }
  }

  const restoreWithRefresh = async () => {
    try {
      await restoreExpense.mutateAsync({ expenseId: expense.id })
      await queryClient.invalidateQueries()
      toast.success("Expense restored")
    } catch (error) {
      toast.error(failureMessage(error))
    }
  }

  const deleteExpenseWithUndo = async () => {
    const id = expense.id
    try {
      await deleteExpense.mutateAsync({ expenseId: id })
      onClose()
      void queryClient.invalidateQueries()
      toast.success("Expense deleted", {
        action: {
          label: "Undo",
          onClick: () => {
            // The sheet is closed by the time this runs, which would drop
            // mutate() callbacks along with the unmounted observer.
            void (async () => {
              try {
                await restoreExpense.mutateAsync({ expenseId: id })
                await queryClient.invalidateQueries()
                toast.success("Expense restored")
              } catch (error) {
                toast.error(failureMessage(error))
              }
            })()
          },
        },
      })
    } catch (error) {
      toast.error(failureMessage(error))
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="shrink-0 gap-3 border-border border-b px-5 py-4">
        <div className="flex items-start gap-3 pr-8">
          <CategoryIcon category={expense.category} size="md" />
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-xl">
              {expense.description}
            </SheetTitle>
            <SheetDescription className="truncate">
              {formatDate(expense.date)}
              {expense.group_name ? ` · ${expense.group_name}` : " · Direct"}
            </SheetDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <Money
            amountMinor={expense.total_minor}
            className="font-heading font-semibold text-3xl tracking-tight"
            currency={expense.currency}
            tone={deleted ? "muted" : "auto"}
          />
          {effect ? (
            <span
              className={cn(
                "flex items-baseline gap-1 pb-1 text-sm",
                deleted
                  ? "text-muted-foreground"
                  : effect.tone === "owed"
                    ? "text-owed"
                    : "text-owe"
              )}
            >
              {effect.label}
              <Money
                amountMinor={Math.abs(expense.my_effect_minor)}
                className="font-medium"
                currency={expense.currency}
                tone={deleted ? "muted" : effect.tone}
              />
            </span>
          ) : null}
        </div>
        {!isPayment && expense.converted ? (
          <p
            className="flex flex-wrap items-baseline gap-x-1.5 text-muted-foreground text-sm"
            title={convertedAtRates(expense.converted.rates_date)}
          >
            <span aria-hidden>≈</span>
            <Money
              amountMinor={expense.converted.total_minor}
              currency={expense.converted.currency}
              tone="muted"
            />
            <span>total</span>
            <span aria-hidden>·</span>
            <span>your share</span>
            <span aria-hidden>≈</span>
            <Money
              amountMinor={expense.converted.my_share_minor}
              currency={expense.converted.currency}
              tone="muted"
            />
            <span className="sr-only">
              , converted at rates of{" "}
              {ratesDateLabel(expense.converted.rates_date)}
            </span>
          </p>
        ) : null}
        {deleted ? (
          <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
            <span className="text-destructive">
              This expense is in the bin.
            </span>
            <Button
              disabled={restoreExpense.isPending}
              onClick={() => void restoreWithRefresh()}
              size="xs"
              variant="outline"
            >
              <RotateCcw />
              Restore
            </Button>
          </div>
        ) : null}
      </SheetHeader>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
        <p className="text-muted-foreground text-xs">
          Added by {midSentenceName(expense.created_by, meId)} on{" "}
          {formatDate(expense.created_at.slice(0, 10))}
          {deleted
            ? ""
            : expense.updated_by.id !== expense.created_by.id
              ? ` · edited by ${midSentenceName(expense.updated_by, meId)}`
              : expense.updated_at !== expense.created_at
                ? " · edited"
                : ""}
        </p>

        <section className="space-y-2">
          <h3 className="font-medium text-sm">Paid by</h3>
          <div className="space-y-1.5">
            {(expense.payers ?? []).map((payer) => (
              <div
                className="flex items-center gap-2 text-sm"
                key={payer.person.id}
              >
                <PersonAvatar
                  id={payer.person.id}
                  isPlaceholder={payer.person.is_placeholder}
                  name={payer.person.name}
                  size="sm"
                />
                <span className="flex-1">{personName(payer.person)} paid</span>
                <Money
                  amountMinor={payer.paid_minor}
                  className="text-foreground"
                  currency={expense.currency}
                />
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="font-medium text-sm">
            Split
            <span className="ml-1.5 font-normal text-muted-foreground">
              {SPLIT_METHOD_SENTENCE[
                expense.split_method as keyof typeof SPLIT_METHOD_SENTENCE
              ] ?? expense.split_method}
            </span>
          </h3>
          <div className="space-y-1.5">
            {(expense.shares ?? []).map((share) => (
              <div
                className="flex items-center gap-2 text-sm"
                key={share.person.id}
              >
                <PersonAvatar
                  id={share.person.id}
                  isPlaceholder={share.person.is_placeholder}
                  name={share.person.name}
                  size="sm"
                />
                <span className="flex-1">{personName(share.person)}</span>
                {expense.split_method === "percent" && share.value ? (
                  <span className="font-mono text-muted-foreground text-xs">
                    {share.value}%
                  </span>
                ) : null}
                {expense.split_method === "shares" && share.value ? (
                  <span className="text-muted-foreground text-xs">
                    {pluralize(Number(share.value), "share")}
                  </span>
                ) : null}
                <Money
                  amountMinor={share.owed_minor}
                  className="font-medium text-foreground"
                  currency={expense.currency}
                />
              </div>
            ))}
          </div>
        </section>

        {expense.split_method === "itemized" &&
        (expense.items ?? []).length > 0 ? (
          <section className="space-y-2">
            <h3 className="font-medium text-sm">Items</h3>
            <div className="space-y-1.5">
              {(expense.items ?? []).map((item) => (
                <div key={item.id}>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="flex-1 truncate">{item.name}</span>
                    <Money
                      amountMinor={item.amount_minor}
                      className="text-foreground"
                      currency={expense.currency}
                    />
                  </div>
                  <p className="text-muted-foreground text-xs">
                    {(item.person_ids ?? [])
                      .map((personId) =>
                        midSentenceName(
                          (expense.shares ?? []).find(
                            (candidate) => candidate.person.id === personId
                          )?.person,
                          meId
                        )
                      )
                      .join(", ")}
                  </p>
                </div>
              ))}
            </div>
            {expense.extras_minor > 0 ? (
              <div className="flex items-center justify-between border-border border-t pt-2 text-sm">
                <span className="text-muted-foreground">
                  Tax, tip &amp; fees
                </span>
                <Money
                  amountMinor={expense.extras_minor}
                  className="text-foreground"
                  currency={expense.currency}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        {expense.notes ? (
          <section className="space-y-1">
            <h3 className="font-medium text-sm">Notes</h3>
            <p className="whitespace-pre-wrap text-sm">{expense.notes}</p>
          </section>
        ) : null}

        {expense.receipt_url ? (
          <ReceiptPreview url={expense.receipt_url} />
        ) : null}

        {expense.repeat !== "none" ? (
          <section className="flex items-start gap-2 text-sm">
            <Repeat className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p>
                Repeats {repeatLabel[expense.repeat] ?? expense.repeat}
                {schedule ? `, next on ${formatDate(schedule.next_date)}` : ""}
              </p>
              <p className="text-muted-foreground text-xs">
                Editing this expense updates the schedule.
              </p>
            </div>
            {expense.recurring_schedule_id ? (
              <Button
                disabled={stopRecurring.isPending}
                onClick={() =>
                  stopRecurring.mutate(
                    { scheduleId: expense.recurring_schedule_id ?? "" },
                    {
                      onError: (error) => toast.error(failureMessage(error)),
                      onSuccess: async () => {
                        await queryClient.invalidateQueries()
                        toast.success("Recurrence stopped")
                      },
                    }
                  )
                }
                size="xs"
                variant="outline"
              >
                Stop
              </Button>
            ) : null}
          </section>
        ) : null}

        <Separator />

        <section className="space-y-3">
          <h3 className="font-medium text-sm">
            Comments
            {comments.length > 0 ? (
              <span className="ml-1.5 font-normal text-muted-foreground text-xs">
                {comments.length}
              </span>
            ) : null}
          </h3>
          <div className="space-y-3">
            {comments.map((comment) => (
              <div className="flex gap-2" key={comment.id}>
                <PersonAvatar
                  id={comment.author.id}
                  isPlaceholder={comment.author.is_placeholder}
                  name={comment.author.name}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm">
                    <span className="font-medium">
                      {displayName(comment.author, meId)}
                    </span>{" "}
                    <span className="text-muted-foreground text-xs">
                      {formatTime(comment.created_at)}
                    </span>
                  </p>
                  <p className="whitespace-pre-wrap text-sm">{comment.body}</p>
                </div>
                {comment.author.id === meId &&
                !comment.id.startsWith("optimistic-") ? (
                  <Button
                    aria-label="Delete comment"
                    onClick={() =>
                      deleteComment.mutate(
                        {
                          commentId: comment.id,
                          expenseId: expense.id,
                        },
                        {
                          onError: (error) =>
                            toast.error(failureMessage(error)),
                          onSuccess: async () => {
                            await queryClient.invalidateQueries()
                          },
                        }
                      )
                    }
                    size="icon-xs"
                    variant="ghost"
                  >
                    <Trash2 />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void submitComment()
            }}
          >
            <Input
              aria-label="Add a comment"
              className="h-9"
              onChange={(event) => setCommentDraft(event.target.value)}
              placeholder="Add a comment"
              value={commentDraft}
            />
            <Button
              aria-label="Send comment"
              disabled={addComment.isPending || commentDraft.trim() === ""}
              size="icon-sm"
              type="submit"
            >
              {addComment.isPending ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Send />
              )}
            </Button>
          </form>
        </section>

        {history.length > 0 ? (
          <section className="space-y-3 border-border border-t pt-4">
            <Button
              aria-expanded={showHistory}
              className="-ml-2.5"
              onClick={() => setShowHistory((open) => !open)}
              size="xs"
              variant="ghost"
            >
              {showHistory ? "Hide history" : "Show history"}
              <ChevronDown
                className={cn(
                  "size-3.5 transition-transform",
                  showHistory && "rotate-180"
                )}
              />
            </Button>
            {showHistory ? (
              <ol className="space-y-3">
                {history.map((activity) => (
                  <li className="flex gap-2 text-sm" key={activity.id}>
                    <PersonAvatar
                      id={activity.actor?.id ?? "unknown"}
                      isPlaceholder={activity.actor?.is_placeholder}
                      name={activity.actor?.name ?? "?"}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-1.5">
                        {activitySentence(activity, meId)}
                        {activity.via_agent ? (
                          <span className="rounded-full bg-secondary px-1.5 py-0.5 font-medium text-[10px] text-secondary-foreground">
                            via agent
                          </span>
                        ) : null}
                      </p>
                      <p className="text-muted-foreground text-xs">
                        {formatTime(activity.created_at)}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            ) : null}
          </section>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-border border-t px-5 py-3">
        <Button
          disabled={!editor || deleted}
          onClick={() => {
            if (isPayment) {
              settleUp?.open({ payment: expense })
            } else {
              editor?.open({ expenseId: expense.id })
            }
            onClose()
          }}
          size="sm"
          variant="outline"
        >
          <Pencil />
          Edit
        </Button>
        {!isPayment && !deleted ? (
          <Button
            disabled={!editor}
            onClick={() => {
              editor?.open({ duplicateOfId: expense.id })
              onClose()
            }}
            size="sm"
            variant="outline"
          >
            Duplicate
          </Button>
        ) : null}
        <span className="ml-auto" />
        {deleted ? (
          <Button
            disabled={restoreExpense.isPending}
            onClick={() => void restoreWithRefresh()}
            size="sm"
          >
            <RotateCcw />
            Restore
          </Button>
        ) : (
          <Button
            disabled={deleteExpense.isPending}
            onClick={() => void deleteExpenseWithUndo()}
            size="sm"
            variant="destructive"
          >
            <Trash2 />
            Delete
          </Button>
        )}
      </div>
    </div>
  )
}

function ReceiptPreview({ url }: { url: string }) {
  const [failed, setFailed] = useState(false)

  return (
    <section className="space-y-2">
      <h3 className="font-medium text-sm">Receipt</h3>
      {failed ? (
        <a
          className="inline-flex items-center gap-1.5 text-sm underline underline-offset-2"
          href={url}
          rel="noreferrer"
          target="_blank"
        >
          <FileText className="size-4" />
          Open receipt
        </a>
      ) : (
        <a href={url} rel="noreferrer" target="_blank">
          <img
            alt="Receipt"
            className="max-h-72 w-full rounded-md border border-border object-contain"
            onError={() => setFailed(true)}
            src={url}
          />
        </a>
      )}
    </section>
  )
}

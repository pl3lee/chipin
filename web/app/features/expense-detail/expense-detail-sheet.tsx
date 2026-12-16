import { describeActivity } from "@chipin/core/activity"
import { localDateISO } from "@chipin/core/date"
import { deleteExpenseMutationKey } from "@chipin/core/delete-expense"
import { SPLIT_METHOD_SENTENCE } from "@chipin/core/expense-editor"
import { expenseEffect } from "@chipin/core/expense-effect"
import type { CommentBody, Expense, Person } from "@chipin/core/generated/model"
import { type PaymentDetails, paymentDetails } from "@chipin/core/payment"
import { displayName, midSentenceName } from "@chipin/core/person"
import { useIsMutating, useQueryClient } from "@tanstack/react-query"
import {
  ArrowRight,
  ChevronDown,
  Copy,
  FileText,
  Loader2,
  MoreHorizontal,
  Pencil,
  Repeat,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react"
import { useMemo, useRef, useState } from "react"
import { useSearchParams } from "react-router"
import { toast } from "sonner"
import { CategoryIcon } from "~/components/category-icon"
import { Money } from "~/components/money"
import { PersonAvatar } from "~/components/person-avatar"
import { Button } from "~/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { Input } from "~/components/ui/input"
import { Separator } from "~/components/ui/separator"
import {
  Sheet,
  SheetBody,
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
import { isClaimChecklist } from "~/features/expenses/item-claims"
import { BlockPersonDialog } from "~/features/people/block-person-dialog"
import { ReportDialog } from "~/features/people/report-dialog"
import { useOptionalSettleUp } from "~/features/settle-up/settle-up-context"
import { errorMessage } from "~/features/shell/error-message"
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
import { successData } from "~/lib/api-response"
import { stopHotkeyPropagation } from "~/lib/hotkey-guard"
import { pluralize } from "~/lib/plural"
import { cn } from "~/lib/utils"

import { ClaimLines } from "./claim-lines"

export function ExpenseDetailSheetHost() {
  const [searchParams, setSearchParams] = useSearchParams()
  const expenseId = searchParams.get("expense")
  const conversionId = searchParams.get("conversion")

  const close = () => {
    const next = new URLSearchParams(searchParams)
    next.delete("expense")
    next.delete("conversion")
    setSearchParams(next, { preventScrollReset: true, replace: true })
  }

  return (
    <ExpenseDetailSheet
      conversionId={conversionId}
      expenseId={expenseId}
      onClose={close}
      open={expenseId !== null || conversionId !== null}
    />
  )
}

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

export type ExpenseDetailSheetProps = {
  conversionId?: string | null
  expenseId: string | null
  onClose: () => void
  open: boolean
}

export function ExpenseDetailSheet({
  conversionId,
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
  const openExpenseRef = useRef(expenseId)
  openExpenseRef.current = expenseId

  const isLoading = open && expenseId !== null && expenseQuery.isLoading

  return (
    <Sheet onOpenChange={(next) => !next && onClose()} open={open}>
      <SheetContent
        className="ph-no-capture overflow-hidden p-0 data-[side=right]:w-full sm:data-[side=right]:max-w-lg"
        onKeyDown={stopHotkeyPropagation}
        side="right"
      >
        {conversionId ? (
          <ConversionDetail
            conversionId={conversionId}
            meId={me?.id ?? ""}
            onClose={onClose}
          />
        ) : isLoading ? (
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
            isStillOpen={() => openExpenseRef.current === expense.id}
            key={expense.id}
            expense={expense}
            meId={me?.id ?? ""}
            onClose={onClose}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}

function PaymentParties({
  meId,
  payment,
}: {
  meId: string
  payment: PaymentDetails
}) {
  const parties = [
    { label: "From", person: payment.sender },
    { label: "To", person: payment.receiver },
  ]

  return (
    <div className="rounded-md border border-border p-4">
      <dl className="flex items-center gap-3 text-sm">
        {parties.map(({ label, person }, index) => (
          <div className="flex min-w-0 flex-1 items-center gap-3" key={label}>
            {index > 0 ? (
              <ArrowRight
                aria-hidden
                className="size-4 shrink-0 text-muted-foreground"
              />
            ) : null}
            <div className="min-w-0">
              <dt className="text-muted-foreground text-xs">{label}</dt>
              <dd className="flex min-w-0 items-center gap-2">
                {person ? (
                  <PersonAvatar
                    id={person.id}
                    isPlaceholder={person.is_placeholder}
                    name={person.name}
                    size="sm"
                  />
                ) : null}
                <span className="truncate">
                  {displayName(person, meId, "Unknown")}
                </span>
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </div>
  )
}

function ExpenseDetail({
  expense,
  isStillOpen,
  meId,
  onClose,
}: {
  expense: Expense
  isStillOpen: () => boolean
  meId: string
  onClose: () => void
}) {
  const personName = (person: Person) => displayName(person, meId)
  const editor = useOptionalExpenseEditor()
  const settleUp = useOptionalSettleUp()
  const queryClient = useQueryClient()
  const [commentDraft, setCommentDraft] = useState("")
  const [reportTarget, setReportTarget] = useState<{
    id: string
    kind: "expense" | "comment"
    title: string
    reportedName?: string
  } | null>(null)
  const [blocking, setBlocking] = useState<{ id: string; name: string } | null>(
    null
  )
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
  const deleteExpense = useDeleteV1ExpensesByExpenseId({
    mutation: { mutationKey: deleteExpenseMutationKey(expense.id) },
  })
  const menuLocked =
    useIsMutating({ mutationKey: deleteExpenseMutationKey(expense.id) }) > 0
  const restoreExpense = usePostV1ExpensesByExpenseIdRestore()

  const comments = useMemo(() => {
    const server = successData(commentsQuery.data?.data)?.comments ?? []
    return [...server, ...optimisticComments]
  }, [commentsQuery.data, optimisticComments])
  const history = successData(historyQuery.data?.data)?.activities ?? []
  const schedule = (
    successData(recurringQuery.data?.data)?.schedules ?? []
  ).find((candidate) => candidate.id === expense.recurring_schedule_id)
  const payment = paymentDetails(expense, meId)
  const isPayment = payment !== null
  const deleted = expense.deleted_at !== null

  const effect = expenseEffect(expense, meId)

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
      toast.error(errorMessage(error))
    }
  }

  const restoreWithRefresh = async () => {
    try {
      await restoreExpense.mutateAsync({ expenseId: expense.id })
      await queryClient.invalidateQueries()
      toast.success("Expense restored")
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const deleteExpenseWithUndo = async () => {
    if (menuLocked) {
      return
    }
    const id = expense.id
    try {
      await deleteExpense.mutateAsync({ expenseId: id })
      if (isStillOpen()) {
        onClose()
      }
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
                toast.error(errorMessage(error))
              }
            })()
          },
        },
      })
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const openEdit = () => {
    if (isPayment) {
      settleUp?.open({ payment: expense })
    } else {
      editor?.open({ expenseId: expense.id })
    }
    onClose()
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <SheetHeader className="shrink-0 gap-3 border-border border-b px-5 py-4">
        <div className="flex items-start gap-3 pr-8">
          <CategoryIcon category={expense.category} size="md" />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <SheetTitle className="line-clamp-2 min-w-0 flex-1 break-words text-xl">
                {payment ? payment.title : expense.description}
              </SheetTitle>
              <div className="flex shrink-0 items-center gap-1">
                {!deleted ? (
                  <Button
                    className="min-h-11 px-2 sm:h-8"
                    disabled={!editor || menuLocked}
                    onClick={openEdit}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    <Pencil />
                    <span className="hidden sm:inline">Edit</span>
                    <span className="sr-only sm:hidden">Edit</span>
                  </Button>
                ) : null}
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        aria-label="More actions"
                        className="size-11 sm:size-8"
                        disabled={menuLocked}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                      />
                    }
                  >
                    <MoreHorizontal />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!deleted && !isPayment ? (
                      <DropdownMenuItem
                        disabled={!editor}
                        onClick={() => {
                          // Keeps the source in the URL so browser Back returns to it.
                          editor?.open({ duplicateOfId: expense.id })
                        }}
                      >
                        <Copy />
                        Duplicate
                      </DropdownMenuItem>
                    ) : null}
                    {!deleted ? (
                      <DropdownMenuItem
                        className="text-destructive"
                        onClick={() => void deleteExpenseWithUndo()}
                      >
                        <Trash2 />
                        Delete
                      </DropdownMenuItem>
                    ) : null}
                    {!deleted ? <DropdownMenuSeparator /> : null}
                    <DropdownMenuItem
                      onClick={() =>
                        setReportTarget({
                          id: expense.id,
                          kind: "expense",
                          title: "Report expense",
                        })
                      }
                    >
                      Report
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <SheetDescription className="mt-1 break-words">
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
            tone={deleted ? "muted" : "ink"}
          />
          {effect && effect.tone !== "muted" ? (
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
                amountMinor={effect.amountMinor}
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
              className="min-h-11 sm:h-7"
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

      <SheetBody className="space-y-5 px-5 py-4">
        <p className="truncate text-muted-foreground text-xs">
          Added by {midSentenceName(expense.created_by, meId)} on{" "}
          {formatDate(localDateISO(expense.created_at) ?? expense.created_at)}
          {deleted
            ? ""
            : expense.updated_by.id !== expense.created_by.id
              ? ` · edited by ${midSentenceName(expense.updated_by, meId)}`
              : expense.updated_at !== expense.created_at
                ? " · edited"
                : ""}
        </p>

        <Separator />

        {payment ? (
          <PaymentParties meId={meId} payment={payment} />
        ) : (
          <>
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
                    <span className="flex-1">
                      {personName(payer.person)} paid
                    </span>
                    <Money
                      amountMinor={payer.paid_minor}
                      className="text-foreground"
                      currency={expense.currency}
                    />
                  </div>
                ))}
              </div>
            </section>

            {isClaimChecklist(expense) ? (
              <ClaimLines expense={expense} meId={meId} readOnly={deleted} />
            ) : null}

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

            {!isClaimChecklist(expense) &&
            expense.split_method === "itemized" &&
            (expense.items ?? []).length > 0 ? (
              <ItemLines expense={expense} meId={meId} />
            ) : null}
          </>
        )}

        {expense.notes ? (
          payment ? (
            <section className="space-y-1 rounded-md border border-border p-4">
              <h3 className="text-muted-foreground text-xs">Note</h3>
              <p className="whitespace-pre-wrap text-sm">{expense.notes}</p>
            </section>
          ) : (
            <section className="space-y-1">
              <h3 className="font-medium text-sm">Notes</h3>
              <p className="whitespace-pre-wrap text-sm">{expense.notes}</p>
            </section>
          )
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
                      onError: (error) => toast.error(errorMessage(error)),
                      onSuccess: async () => {
                        await queryClient.invalidateQueries()
                        toast.success("Recurrence stopped")
                      },
                    }
                  )
                }
                className="min-h-11 sm:h-7"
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
                          onError: (error) => toast.error(errorMessage(error)),
                          onSuccess: async () => {
                            await queryClient.invalidateQueries()
                          },
                        }
                      )
                    }
                    className="size-11 sm:size-6"
                    size="icon-xs"
                    variant="ghost"
                  >
                    <Trash2 />
                  </Button>
                ) : null}
                {comment.author.id !== meId &&
                !comment.id.startsWith("optimistic-") ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          aria-label="Comment actions"
                          className="size-11 sm:size-7"
                          size="icon-sm"
                          variant="ghost"
                        />
                      }
                    >
                      <MoreHorizontal />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onClick={() =>
                          setReportTarget({
                            id: comment.id,
                            kind: "comment",
                            title: "Report comment",
                            reportedName: displayName(comment.author, meId),
                          })
                        }
                      >
                        Report comment
                      </DropdownMenuItem>
                      {!comment.author.is_deleted ? (
                        <DropdownMenuItem
                          onClick={() =>
                            setBlocking({
                              id: comment.author.id,
                              name: displayName(comment.author, meId),
                            })
                          }
                        >
                          Block {displayName(comment.author, meId)}
                        </DropdownMenuItem>
                      ) : null}
                    </DropdownMenuContent>
                  </DropdownMenu>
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
              className="size-11 shrink-0 sm:size-9"
              disabled={addComment.isPending || commentDraft.trim() === ""}
              size="icon-sm"
              title={
                commentDraft.trim() === ""
                  ? "Write a comment to send it"
                  : undefined
              }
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
              className="-ml-2.5 min-h-11 text-sm sm:h-8"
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
                      <p>
                        {describeActivity(activity, meId, "expenseHistory").map(
                          (segment) =>
                            segment.emphasis ? (
                              <strong className="font-medium" key={segment.id}>
                                {segment.text}
                              </strong>
                            ) : (
                              <span key={segment.id}>{segment.text}</span>
                            )
                        )}
                        {activity.via_agent ? (
                          <span className="ml-1.5 rounded-full bg-secondary px-1.5 py-0.5 font-medium text-[10px] text-secondary-foreground">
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
      </SheetBody>
      {reportTarget ? (
        <ReportDialog
          kind={reportTarget.kind}
          onOpenChange={(open) => {
            if (!open) setReportTarget(null)
          }}
          open
          targetId={reportTarget.id}
          title={reportTarget.title}
          reportedName={reportTarget.reportedName}
        />
      ) : null}
      {blocking ? (
        <BlockPersonDialog
          name={blocking.name}
          onOpenChange={(open) => {
            if (!open) setBlocking(null)
          }}
          open
          personId={blocking.id}
        />
      ) : null}
    </div>
  )
}

function ItemLines({ expense, meId }: { expense: Expense; meId: string }) {
  return (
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
          <span className="text-muted-foreground">Tax, tip &amp; fees</span>
          <Money
            amountMinor={expense.extras_minor}
            className="text-foreground"
            currency={expense.currency}
          />
        </div>
      ) : null}
    </section>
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

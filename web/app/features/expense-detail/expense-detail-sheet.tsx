import { commentForActivity, describeActivity } from "@chipin/core/activity"
import {
  commentDraftAfterFailure,
  isOptimisticComment,
  listComments,
  optimisticCommentAuthor,
  optimisticCommentId,
  sendExpenseComment,
} from "@chipin/core/comments"
import { localDateISO, shortDateLabel } from "@chipin/core/date"
import { deleteExpenseMutationKey } from "@chipin/core/delete-expense"
import { SPLIT_METHOD_SENTENCE } from "@chipin/core/expense-editor"
import { expenseEffect } from "@chipin/core/expense-effect"
import type { Expense, Person } from "@chipin/core/generated/model"
import { EXTRAS_SPLIT_NOTE } from "@chipin/core/item-claims"
import { type PaymentDetails, paymentDetails } from "@chipin/core/payment"
import { displayName, midSentenceName } from "@chipin/core/person"
import {
  type InfiniteData,
  useIsMutating,
  useQueryClient,
} from "@tanstack/react-query"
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
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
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
import { ratesDateLabel } from "~/features/conversion/conversion"
import { ConversionDetail } from "~/features/conversion/conversion-detail"
import { useOptionalExpenseEditor } from "~/features/expense-editor/editor-context"
import { isClaimChecklist } from "~/features/expenses/item-claims"
import { BlockPersonDialog } from "~/features/people/block-person-dialog"
import { ReportDialog } from "~/features/people/report-dialog"
import { StopRecurringDialog } from "~/features/settings/stop-recurring-dialog"
import { useOptionalSettleUp } from "~/features/settle-up/settle-up-context"
import { errorMessage } from "~/features/shell/error-message"
import {
  getGetV1ActivityQueryKey,
  getGetV1ExpensesByExpenseIdCommentsQueryKey,
  type getV1ActivityResponse,
  useDeleteV1ExpensesByExpenseId,
  useDeleteV1ExpensesByExpenseIdCommentsByCommentId,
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
import {
  commentsFor,
  commentsQueryFn,
  updateCachedComments,
} from "./comments-cache"

export function ExpenseDetailSheetHost() {
  const [searchParams, setSearchParams] = useSearchParams()
  const expenseId = searchParams.get("expense")
  const conversionId = searchParams.get("conversion")
  const activityId = searchParams.get("activity")
  const commentsRequested = searchParams.get("section") === "comments"
  const previousRoute = useRef({ expenseId, activityId, commentsRequested })
  const previous = previousRoute.current
  const inheritedTarget =
    previous.expenseId !== null &&
    previous.expenseId !== expenseId &&
    previous.activityId === activityId &&
    previous.commentsRequested
  const openComments =
    expenseId !== null &&
    conversionId === null &&
    commentsRequested &&
    !inheritedTarget

  useLayoutEffect(() => {
    if (!inheritedTarget) {
      previousRoute.current = { expenseId, activityId, commentsRequested }
    }
    if (openComments || (!commentsRequested && activityId === null)) return

    const next = new URLSearchParams(searchParams)
    next.delete("section")
    next.delete("activity")
    setSearchParams(next, { preventScrollReset: true, replace: true })
  }, [
    activityId,
    commentsRequested,
    expenseId,
    inheritedTarget,
    openComments,
    searchParams,
    setSearchParams,
  ])

  const close = () => {
    const next = new URLSearchParams(searchParams)
    next.delete("expense")
    next.delete("conversion")
    next.delete("section")
    next.delete("activity")
    setSearchParams(next, { preventScrollReset: true, replace: true })
  }

  return (
    <ExpenseDetailSheet
      commentsTarget={openComments ? { activityId } : null}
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

type CommentsTarget = { activityId: string | null }

export type ExpenseDetailSheetProps = {
  commentsTarget?: CommentsTarget | null
  conversionId?: string | null
  expenseId: string | null
  onClose: () => void
  open: boolean
}

export function ExpenseDetailSheet({
  commentsTarget = null,
  conversionId,
  expenseId,
  onClose,
  open,
}: ExpenseDetailSheetProps) {
  const [retained, setRetained] = useState<{
    commentsTarget: CommentsTarget | null
    conversionId: string | null
    expenseId: string | null
  } | null>(null)
  const [entered, setEntered] = useState(false)
  const selectedConversionId = conversionId ?? null
  if (
    open &&
    (retained?.expenseId !== expenseId ||
      retained?.conversionId !== selectedConversionId ||
      retained?.commentsTarget?.activityId !== commentsTarget?.activityId)
  ) {
    setRetained({
      commentsTarget,
      expenseId,
      conversionId: selectedConversionId,
    })
  }
  const detailExpenseId = open ? expenseId : (retained?.expenseId ?? null)
  const detailConversionId = open
    ? selectedConversionId
    : (retained?.conversionId ?? null)
  const meQuery = useGetV1Me()
  const expenseQuery = useGetV1ExpensesByExpenseId(detailExpenseId ?? "", {
    query: {
      enabled: detailExpenseId !== null && detailConversionId === null,
    },
  })
  const expense = successData(expenseQuery.data?.data)
  const me = successData(meQuery.data?.data)
  const openExpenseRef = useRef<string | null>(null)
  openExpenseRef.current = open && !selectedConversionId ? expenseId : null

  return (
    <Sheet
      onOpenChange={(next) => !next && onClose()}
      onOpenChangeComplete={(next) => {
        setEntered(next)
        if (!next && !open) setRetained(null)
      }}
      open={open}
    >
      <SheetContent
        className="ph-no-capture overflow-hidden p-0 data-[side=right]:w-full sm:data-[side=right]:max-w-lg"
        onKeyDown={stopHotkeyPropagation}
        side="right"
      >
        {detailConversionId ? (
          <ConversionDetail
            key={detailConversionId}
            conversionId={detailConversionId}
            meId={me?.id ?? ""}
            onClose={onClose}
          />
        ) : detailExpenseId === null ? null : expenseQuery.isLoading ? (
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
            key={expense.conversion_id}
            conversionId={expense.conversion_id}
            meId={me?.id ?? ""}
            onClose={onClose}
          />
        ) : (
          <ExpenseDetail
            authorError={meQuery.error}
            commentsTarget={
              open ? commentsTarget : (retained?.commentsTarget ?? null)
            }
            readyToFocus={open && entered}
            isStillOpen={() => openExpenseRef.current === expense.id}
            key={expense.id}
            expense={expense}
            me={me}
            meId={me?.id ?? ""}
            onClose={onClose}
            onRetryAuthor={() => void meQuery.refetch()}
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
  authorError,
  commentsTarget,
  expense,
  isStillOpen,
  me,
  meId,
  onClose,
  onRetryAuthor,
  readyToFocus,
}: {
  authorError: unknown
  commentsTarget: CommentsTarget | null
  expense: Expense
  isStillOpen: () => boolean
  me: Person | null
  meId: string
  onClose: () => void
  onRetryAuthor: () => void
  readyToFocus: boolean
}) {
  const personName = (person: Person) => displayName(person, meId)
  const editor = useOptionalExpenseEditor()
  const settleUp = useOptionalSettleUp()
  const queryClient = useQueryClient()
  const [commentDraft, setCommentDraft] = useState("")
  const [commentSending, setCommentSending] = useState(false)
  const commentSendInFlight = useRef(false)
  const commentSequence = useRef(0)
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
  const commentsQuery = useGetV1ExpensesByExpenseIdComments(expense.id, {
    query: { queryFn: commentsQueryFn(queryClient, expense.id) },
  })
  const historyQuery = useGetV1ExpensesByExpenseIdHistory(expense.id)
  const recurringQuery = useGetV1Recurring()
  const addComment = usePostV1ExpensesByExpenseIdComments()
  const deleteComment = useDeleteV1ExpensesByExpenseIdCommentsByCommentId()
  const deleteExpense = useDeleteV1ExpensesByExpenseId({
    mutation: { mutationKey: deleteExpenseMutationKey(expense.id) },
  })
  const menuLocked =
    useIsMutating({ mutationKey: deleteExpenseMutationKey(expense.id) }) > 0
  const restoreExpense = usePostV1ExpensesByExpenseIdRestore()

  const commentListBody = successData(commentsQuery.data?.data)
  const commentsReady = commentListBody !== null
  const authorReady = me !== null && meId !== ""
  const canSendComment = commentsReady && authorReady
  const visibleComments = commentListBody?.comments
  const comments = listComments(commentListBody)
  const activityId = commentsTarget?.activityId ?? null
  const activity = useMemo(() => {
    if (!activityId) return undefined

    const feeds = queryClient.getQueriesData<
      InfiniteData<getV1ActivityResponse>
    >({
      queryKey: getGetV1ActivityQueryKey(),
    })
    return feeds
      .flatMap(([, feed]) => feed?.pages ?? [])
      .flatMap((page) => successData(page.data)?.activities ?? [])
      .find(
        (event) =>
          event.id === activityId &&
          event.expense_id === expense.id &&
          event.kind === "comment_added"
      )
  }, [activityId, expense.id, queryClient])
  const highlightedCommentId =
    activity && visibleComments
      ? commentForActivity(activity, expense.id, visibleComments)
      : null

  const commentsHeadingRef = useRef<HTMLHeadingElement>(null)
  const activityCommentRef = useRef<HTMLElement>(null)
  const lastJump = useRef<string | null | undefined>(undefined)
  const highlightedCommentLabel = useId()
  const jumpToComments = useCallback(() => {
    const target = activityCommentRef.current ?? commentsHeadingRef.current
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: "start", behavior: "instant" })
  }, [])
  const commentsRequested = commentsTarget !== null
  const waitingForComment =
    activity !== undefined &&
    visibleComments === undefined &&
    commentsQuery.isLoading

  useLayoutEffect(() => {
    if (!commentsRequested || !readyToFocus) {
      lastJump.current = undefined
      return
    }
    if (waitingForComment || lastJump.current === activityId) return
    lastJump.current = activityId
    jumpToComments()
  }, [
    activityId,
    commentsRequested,
    readyToFocus,
    waitingForComment,
    jumpToComments,
  ])

  const history = successData(historyQuery.data?.data)?.activities ?? []
  const schedule = (
    successData(recurringQuery.data?.data)?.schedules ?? []
  ).find((candidate) => candidate.id === expense.recurring_schedule_id)
  const payment = paymentDetails(expense, meId)
  const isPayment = payment !== null
  const deleted = expense.deleted_at !== null

  const effect = expenseEffect(expense, meId)

  const commentsKey = getGetV1ExpensesByExpenseIdCommentsQueryKey(expense.id)
  const commentWrites = commentsFor(queryClient)

  const submitComment = async (body: string) => {
    if (!canSendComment || me === null) {
      return
    }
    await sendExpenseComment({
      author: optimisticCommentAuthor(me),
      body,
      canSend: () => canSendComment,
      cancelReads: () => queryClient.cancelQueries({ queryKey: commentsKey }),
      comments: commentWrites,
      createdAt: new Date().toISOString(),
      expenseId: expense.id,
      id: optimisticCommentId(commentSequence.current++),
      isCurrent: () => !commentWrites.closed,
      post: async (draft) => {
        const response = await addComment.mutateAsync({
          data: { body: draft },
          expenseId: expense.id,
        })
        return successData(response.data)
      },
      refresh: () => queryClient.invalidateQueries(),
      updateComments: (update) =>
        updateCachedComments(queryClient, expense.id, update),
    })
  }

  const sendComment = async () => {
    const body = commentDraft.trim()
    if (!canSendComment || body === "" || commentSendInFlight.current) {
      return
    }
    commentSendInFlight.current = true
    setCommentSending(true)
    setCommentDraft("")
    try {
      await submitComment(body)
    } catch (error) {
      if (!commentWrites.closed) {
        setCommentDraft((current) => commentDraftAfterFailure(current, body))
        toast.error(errorMessage(error))
      }
    } finally {
      commentSendInFlight.current = false
      setCommentSending(false)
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
        <div className="flex flex-wrap items-start gap-x-3 gap-y-2 pr-9">
          <CategoryIcon category={expense.category} size="md" />
          <div className="min-w-[88px] flex-1 basis-0">
            <SheetTitle className="line-clamp-2 break-words text-xl">
              {payment ? payment.title : expense.description}
            </SheetTitle>
            <SheetDescription className="mt-1 break-words">
              {isPayment ? (
                <>
                  Payment date{" "}
                  <time dateTime={expense.date}>
                    {formatDate(expense.date)}
                  </time>
                  {expense.group_name
                    ? ` · ${expense.group_name}`
                    : " · Direct"}
                </>
              ) : (
                <>
                  {expense.group_name || "Direct"} ·{" "}
                  <span className="sr-only">Expense date </span>
                  <time dateTime={expense.date}>
                    <span aria-hidden="true">
                      {shortDateLabel(expense.date)}
                    </span>
                    <span className="sr-only">{formatDate(expense.date)}</span>
                  </time>
                </>
              )}
            </SheetDescription>
          </div>
          <div className="flex max-w-full flex-wrap items-center gap-1">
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
        <div className="flex flex-wrap items-end gap-3">
          <Money
            amountMinor={expense.total_minor}
            className="wrap-anywhere min-w-0 max-w-full font-heading font-semibold text-3xl tracking-tight"
            currency={expense.currency}
            tone={deleted ? "muted" : "ink"}
          />
          {effect && effect.tone !== "muted" ? (
            <span
              className={cn(
                "flex min-w-0 max-w-full flex-wrap items-baseline gap-1 pb-1 text-sm",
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
                className="wrap-anywhere min-w-0 max-w-full font-medium"
                currency={expense.currency}
                tone={deleted ? "muted" : effect.tone}
              />
            </span>
          ) : null}
        </div>
        {commentsRequested ? (
          <Button
            className="min-h-11 self-start"
            onClick={jumpToComments}
            size="sm"
            type="button"
            variant="outline"
          >
            {highlightedCommentId ? "Jump to comment" : "Jump to comments"}
          </Button>
        ) : null}
        {!isPayment && expense.converted ? (
          <div className="@container w-full space-y-2 rounded-md border border-border bg-muted/40 px-3 py-2">
            <p className="text-muted-foreground text-xs">
              Estimated in {expense.converted.currency}
            </p>
            <div className="grid @min-[18rem]:grid-cols-2 grid-cols-1 gap-x-3 gap-y-2">
              <div className="min-w-0">
                <p className="text-muted-foreground text-xs">Your share</p>
                <Money
                  amountMinor={expense.converted.my_share_minor}
                  className="wrap-anywhere block text-base"
                  currency={expense.converted.currency}
                  tone="ink"
                />
              </div>
              <div className="min-w-0 border-border border-t @min-[18rem]:border-t-0 @min-[18rem]:border-l @min-[18rem]:pt-0 pt-2 @min-[18rem]:pl-3">
                <p className="text-muted-foreground text-xs">Expense total</p>
                <Money
                  amountMinor={expense.converted.total_minor}
                  className="wrap-anywhere block text-base"
                  currency={expense.converted.currency}
                  tone="ink"
                />
              </div>
            </div>
            <p className="text-muted-foreground text-xs">
              Rates of{" "}
              <time dateTime={expense.converted.rates_date}>
                {ratesDateLabel(expense.converted.rates_date)}
              </time>
            </p>
          </div>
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
          <ReceiptPreview key={expense.receipt_url} url={expense.receipt_url} />
        ) : null}

        {expense.repeat !== "none" ? (
          <section className="flex items-start gap-2 text-sm">
            <Repeat className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p>
                Repeats {repeatLabel[expense.repeat] ?? expense.repeat}
                {schedule?.next_date
                  ? `, next on ${formatDate(schedule.next_date)}`
                  : ""}
              </p>
              <p className="text-muted-foreground text-xs">
                Editing this expense updates the schedule.
              </p>
            </div>
            {expense.recurring_schedule_id ? (
              <StopRecurringDialog
                active={isStillOpen()}
                key={expense.recurring_schedule_id}
                schedule={{
                  amountMinor:
                    schedule?.template.total_minor ?? expense.total_minor,
                  currency: schedule?.template.currency ?? expense.currency,
                  description:
                    schedule?.template.description ?? expense.description,
                  id: expense.recurring_schedule_id,
                  nextDate: schedule?.next_date,
                }}
                trigger={
                  <Button
                    className="min-h-11"
                    size="xs"
                    type="button"
                    variant="outline"
                  >
                    Stop
                  </Button>
                }
              />
            ) : null}
          </section>
        ) : null}

        <Separator />

        <section className="space-y-3">
          <h3
            className="scroll-mt-3 rounded-sm font-medium text-sm focus-visible:ring-2 focus-visible:ring-ring"
            ref={commentsHeadingRef}
            tabIndex={commentsRequested ? -1 : undefined}
          >
            Comments
            {comments.length > 0 ? (
              <span className="ml-1.5 font-normal text-muted-foreground text-xs">
                {comments.length}
              </span>
            ) : null}
          </h3>
          {!commentsReady ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <span className="text-muted-foreground">
                {commentsQuery.isLoading
                  ? "Loading comments…"
                  : "Comments could not load."}
              </span>
              {!commentsQuery.isLoading ? (
                <Button
                  className="min-h-11 sm:h-8"
                  onClick={() => void commentsQuery.refetch()}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  Retry
                </Button>
              ) : null}
            </div>
          ) : null}
          {!authorReady ? (
            <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2 text-sm">
              <span className="text-muted-foreground">
                {authorError
                  ? `Your profile could not load. ${errorMessage(authorError)}`
                  : "Loading your profile…"}
              </span>
              {authorError ? (
                <Button
                  className="min-h-11 sm:h-8"
                  onClick={onRetryAuthor}
                  size="xs"
                  type="button"
                  variant="outline"
                >
                  Retry
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="space-y-3">
            {comments.map((comment) => {
              const highlighted = comment.id === highlightedCommentId
              return (
                <article
                  aria-labelledby={
                    highlighted ? highlightedCommentLabel : undefined
                  }
                  className={cn(
                    "flex gap-2",
                    highlighted &&
                      "scroll-mt-3 rounded-md bg-accent/50 p-2 ring-1 ring-ring focus-visible:ring-2"
                  )}
                  key={comment.id}
                  ref={highlighted ? activityCommentRef : undefined}
                  tabIndex={highlighted ? -1 : undefined}
                >
                  <PersonAvatar
                    avatarUrl={comment.author.avatar_url}
                    id={comment.author.id}
                    isPlaceholder={comment.author.is_placeholder}
                    name={comment.author.name}
                    size="sm"
                  />
                  <div
                    className="min-w-0 flex-1"
                    id={highlighted ? highlightedCommentLabel : undefined}
                  >
                    <p className="text-sm">
                      <span className="font-medium">
                        {displayName(comment.author, meId)}
                      </span>{" "}
                      <span className="text-muted-foreground text-xs">
                        {formatTime(comment.created_at)}
                      </span>
                    </p>
                    <p className="whitespace-pre-wrap text-sm">
                      {comment.body}
                    </p>
                  </div>
                  {comment.author.id === meId &&
                  !isOptimisticComment(comment) ? (
                    <Button
                      aria-label="Delete comment"
                      onClick={() =>
                        deleteComment.mutate(
                          {
                            commentId: comment.id,
                            expenseId: expense.id,
                          },
                          {
                            onError: (error) => {
                              if (!commentWrites.closed) {
                                toast.error(errorMessage(error))
                              }
                            },
                            onSuccess: async () => {
                              if (!commentWrites.closed) {
                                await queryClient.invalidateQueries()
                              }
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
                  !isOptimisticComment(comment) ? (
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
                </article>
              )
            })}
          </div>
          <form
            className="flex items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void sendComment()
            }}
          >
            <Input
              aria-label="Add a comment"
              className="h-9"
              disabled={!canSendComment}
              onChange={(event) => setCommentDraft(event.target.value)}
              placeholder="Add a comment"
              value={commentDraft}
            />
            <Button
              aria-label="Send comment"
              className="size-11 shrink-0 sm:size-9"
              disabled={
                !canSendComment || commentSending || commentDraft.trim() === ""
              }
              size="icon-sm"
              title={
                !canSendComment
                  ? "Comments are unavailable"
                  : commentDraft.trim() === ""
                    ? "Write a comment to send it"
                    : undefined
              }
              type="submit"
            >
              {commentSending ? <Loader2 className="animate-spin" /> : <Send />}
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
        <div className="border-border border-t pt-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Tax, tip &amp; fees</span>
            <Money
              amountMinor={expense.extras_minor}
              className="text-foreground"
              currency={expense.currency}
            />
          </div>
          <p className="text-muted-foreground text-xs">{EXTRAS_SPLIT_NOTE}</p>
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

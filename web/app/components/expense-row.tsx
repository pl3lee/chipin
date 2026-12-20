import { expenseEffect } from "@chipin/core/expense-effect"
import { deletedExpenseLabel } from "@chipin/core/expense-search"
import type { Expense } from "@chipin/core/generated/model"
import { displayName, midSentenceName } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeftRight, HandCoins, Repeat, RotateCcw } from "lucide-react"
import type { ReactNode } from "react"
import { Link, useLocation } from "react-router"
import { toast } from "sonner"
import { CategoryIcon } from "~/components/category-icon"
import { Money } from "~/components/money"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { ApproxAmount } from "~/features/conversion/approx-amount"
import { expenseConvertedAmount } from "~/features/conversion/conversion"
import { useExpenseHighlight } from "~/features/expense-editor/use-expense-highlight"
import { claimPillLabel, unclaimedCount } from "~/features/expenses/item-claims"
import { errorMessage } from "~/features/shell/error-message"
import {
  usePostV1ConversionsByConversionIdRestore,
  usePostV1ExpensesByExpenseIdRestore,
} from "~/generated/api/client"
import { cn } from "~/lib/utils"

export type ExpenseRowProps = {
  expense: Expense
  meId: string
  showGroup?: boolean
}

const dateLabel = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) {
    return value
  }

  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3])
  )
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
  }).format(date)
}

const payerNames = (expense: Expense, meId: string) => {
  const payers = expense.payers ?? []
  if (payers.length === 0) {
    return "Nobody"
  }

  const names = payers.map((payer) => displayName(payer.person, meId))
  if (names.length <= 2) {
    return names.join(" and ")
  }

  return `${names[0]} and ${names.length - 1} others`
}

type RestoreTarget =
  | { conversionId: string; kind: "conversion" }
  | { expenseId: string; kind: "expense" }

function Restore({ target }: { target: RestoreTarget }) {
  const queryClient = useQueryClient()
  const expenseRestore = usePostV1ExpensesByExpenseIdRestore()
  const conversionRestore = usePostV1ConversionsByConversionIdRestore()
  const conversion = target.kind === "conversion"

  const callbacks = {
    onError: (error: Error) =>
      toast.error(
        errorMessage(
          error,
          `ChipIn couldn't restore that ${conversion ? "conversion" : "expense"}.`
        )
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries()
      toast.success(conversion ? "Conversion restored" : "Expense restored")
    },
  }

  return (
    <Button
      disabled={
        conversion ? conversionRestore.isPending : expenseRestore.isPending
      }
      onClick={() => {
        if (target.kind === "conversion") {
          conversionRestore.mutate(
            { conversionId: target.conversionId },
            callbacks
          )
          return
        }
        expenseRestore.mutate({ expenseId: target.expenseId }, callbacks)
      }}
      size="xs"
      variant="outline"
    >
      <RotateCcw />
      Restore
    </Button>
  )
}

const rowClassName =
  "flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 max-sm:gap-[8px] max-sm:px-[8px] py-2.5 transition-colors hover:bg-muted/60"

export function ExpenseRow({
  expense,
  meId,
  showGroup = false,
}: ExpenseRowProps) {
  const highlight = useExpenseHighlight()
  const highlightKind =
    highlight?.expenseId === expense.id ? highlight.kind : null
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  params.set("expense", expense.id)
  const href = `${location.pathname}?${params.toString()}`
  const deleted = expense.deleted_at !== null
  const context = [
    dateLabel(expense.date),
    showGroup && expense.group_name ? expense.group_name : null,
  ]
    .filter(Boolean)
    .join(" · ")

  if (expense.kind === "conversion") {
    const rowConverted = deleted
      ? null
      : expenseConvertedAmount(expense.converted)

    return (
      <RowFrame
        deleted={deleted}
        href={href}
        restore={
          expense.conversion_id ? (
            <Restore
              target={{
                conversionId: expense.conversion_id,
                kind: "conversion",
              }}
            />
          ) : null
        }
      >
        <ArrowLeftRight className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-sm">
            {expense.description}
          </span>
          <span className="wrap-anywhere block text-muted-foreground text-xs">
            {context}
          </span>
        </span>
        <span className="max-sm:wrap-anywhere shrink-0 text-right max-sm:max-w-[60%]">
          <span className="block text-muted-foreground text-xs">Converted</span>
          <Money
            amountMinor={
              rowConverted ? rowConverted.amountMinor : expense.total_minor
            }
            className={cn("font-medium text-sm", deleted && "line-through")}
            currency={rowConverted ? rowConverted.currency : expense.currency}
            tone={deleted ? "muted" : "ink"}
          />
        </span>
      </RowFrame>
    )
  }

  const converted = deleted ? null : expenseConvertedAmount(expense.converted)

  if (expense.kind === "payment") {
    const [from, to] = expense.payers ?? []
    const receiver = expense.shares?.[0]
    const paymentEffect = expenseEffect(expense, meId)

    return (
      <RowFrame
        deleted={deleted}
        href={href}
        restore={
          <Restore target={{ expenseId: expense.id, kind: "expense" }} />
        }
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-[9px] bg-muted text-muted-foreground max-sm:size-[32px]">
          <HandCoins className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">
            <span className="font-medium">
              {displayName(from?.person, meId)}
            </span>{" "}
            paid{" "}
            <span className="font-medium">
              {midSentenceName(receiver?.person ?? to?.person, meId)}
            </span>
          </span>
          <span className="wrap-anywhere block text-muted-foreground text-xs">
            {context}
          </span>
        </span>
        <span className="max-sm:wrap-anywhere shrink-0 text-right max-sm:max-w-[60%]">
          <span className="block text-muted-foreground text-xs">
            {paymentEffect?.label ?? "Paid"}
          </span>
          <Money
            amountMinor={expense.total_minor}
            className={cn("font-medium text-sm", deleted && "line-through")}
            currency={expense.currency}
            tone={deleted ? "muted" : "ink"}
          />
          {converted ? (
            <span className="block">
              <ApproxAmount converted={converted} />
            </span>
          ) : null}
        </span>
      </RowFrame>
    )
  }

  const effect = expenseEffect(expense, meId)
  const claimCount = deleted ? 0 : unclaimedCount(expense)

  return (
    <RowFrame
      deleted={deleted}
      highlighted={highlightKind !== null}
      href={href}
      restore={<Restore target={{ expenseId: expense.id, kind: "expense" }} />}
    >
      <CategoryIcon
        category={expense.category}
        className="max-sm:size-[32px]"
      />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5 font-medium text-sm max-sm:flex-wrap">
          <span className="min-w-0 truncate">{expense.description}</span>
          {highlightKind === "new" ? (
            <Badge className="shrink-0 text-[10px]">New</Badge>
          ) : null}
          {expense.repeat && expense.repeat !== "none" ? (
            <Repeat
              aria-label={`repeats ${expense.repeat}`}
              className="size-3 shrink-0 text-muted-foreground"
            />
          ) : null}
          {claimCount > 0 ? (
            <Badge className="h-auto min-w-0 whitespace-normal text-[10px]">
              {claimPillLabel(claimCount)}
            </Badge>
          ) : expense.needs_item_claim_confirmation ? (
            <Badge className="h-auto min-w-0 whitespace-normal text-[10px]">
              Confirm items
            </Badge>
          ) : null}
        </span>
        <span className="wrap-anywhere block min-w-0 text-muted-foreground text-xs">
          {payerNames(expense, meId)} paid{" "}
          <Money
            amountMinor={expense.total_minor}
            className={deleted ? "line-through" : undefined}
            currency={expense.currency}
            tone="ink"
          />
          {converted ? (
            <ApproxAmount className="ml-1" converted={converted} />
          ) : null}
          {" · "}
          {context}
        </span>
      </span>
      {effect === null ? null : effect.tone === "muted" ? (
        <span className="max-sm:wrap-anywhere shrink-0 text-muted-foreground text-xs max-sm:max-w-[60%]">
          {effect.label}
        </span>
      ) : (
        <span className="max-sm:wrap-anywhere shrink-0 text-right max-sm:max-w-[60%]">
          <span className="block text-muted-foreground text-xs">
            {effect.label}
          </span>
          <Money
            amountMinor={effect.amountMinor}
            className={cn("font-medium text-sm", deleted && "line-through")}
            currency={expense.currency}
            tone={deleted ? "muted" : effect.tone}
          />
        </span>
      )}
    </RowFrame>
  )
}

function RowFrame({
  children,
  deleted,
  highlighted = false,
  href,
  restore,
}: {
  children: ReactNode
  deleted: boolean
  highlighted?: boolean
  href: string
  restore: ReactNode
}) {
  if (!deleted) {
    return (
      <Link
        className={cn(
          rowClassName,
          highlighted &&
            "border border-primary/40 bg-primary/10 hover:bg-primary/15"
        )}
        to={href}
      >
        {children}
      </Link>
    )
  }

  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
      <Link
        className={cn(rowClassName, "w-full opacity-70 sm:w-auto")}
        to={href}
      >
        {children}
      </Link>
      <div className="flex items-center gap-2 pl-2 sm:pl-0">
        <Badge className="shrink-0" variant="secondary">
          {deletedExpenseLabel}
        </Badge>
        {restore}
      </div>
    </div>
  )
}

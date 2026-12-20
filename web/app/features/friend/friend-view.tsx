import { canConvertBalances, toConvertedAmount } from "@chipin/core/conversion"
import {
  type FriendBalanceLine,
  friendBalanceClaims,
  friendBalanceLines,
  friendBalanceSentenceParts,
  friendRemindLabel,
  friendRemindLabelParts,
  friendSeeAllExpensesLabel,
  friendShortName,
  outstandingBalances,
} from "@chipin/core/friend"
import { canRemind } from "@chipin/core/person"
import { useQueryClient } from "@tanstack/react-query"
import {
  ArrowLeft,
  ArrowLeftRight,
  BellRing,
  CalendarPlus,
  HandCoins,
  MoreHorizontal,
  Pencil,
  Trash2,
  UserRound,
} from "lucide-react"
import { useState } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { toast } from "sonner"
import { EmptyState } from "~/components/empty-state"
import { ExpenseList } from "~/components/expense-list"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { Skeleton } from "~/components/ui/skeleton"
import { ApproxAmount } from "~/features/conversion/approx-amount"
import { ConvertDialog } from "~/features/conversion/convert-dialog"
import { useExpenseEditor } from "~/features/expense-editor/editor-context"
import {
  BlockPersonDialog,
  useUnblockPerson,
} from "~/features/people/block-person-dialog"
import { ReportDialog } from "~/features/people/report-dialog"
import { useSettleUp } from "~/features/settle-up/settle-up-context"
import { errorMessage } from "~/features/shell/error-message"
import { useMe } from "~/features/shell/use-me"
import {
  useDeleteV1FriendsByPersonId,
  useGetV1Blocks,
  useGetV1FriendsByPersonIdBalance,
  usePostV1Reminders,
} from "~/generated/api/client"
import { successData } from "~/lib/api-response"
import { EditPersonDialog } from "./edit-person-dialog"

function BalanceSentence({
  balances,
  fullName,
  name,
  settled,
}: {
  balances: Parameters<typeof friendBalanceSentenceParts>[1]
  fullName?: string
  name: string
  settled: boolean
}) {
  const parts = friendBalanceSentenceParts(name, balances, fullName)
  return (
    <p
      className={
        settled ? "mt-1 text-muted-foreground text-sm" : "mt-1 text-base"
      }
    >
      {parts.map((part, index) =>
        part.kind === "text" ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: sentence parts are in a fixed order
          <span key={index}>{part.text}</span>
        ) : (
          <span className="whitespace-nowrap" key={part.currency}>
            <Money
              amountMinor={part.amountMinor}
              currency={part.currency}
              tone={part.direction}
            />
          </span>
        )
      )}
    </p>
  )
}

function WhyLines({ lines }: { lines: FriendBalanceLine[] }) {
  if (lines.length === 0) {
    return null
  }

  return (
    <div className="mt-2 space-y-0.5">
      {lines.map((line) => (
        <p
          className="text-muted-foreground text-sm"
          key={line.groupId ?? "direct"}
        >
          {line.groupName ?? "Direct"}:{" "}
          {line.balances.map((balance, index) => (
            <span key={balance.currency}>
              {index > 0 ? " · " : ""}
              {balance.amount_minor > 0 ? "owes you" : "you owe"}{" "}
              <Money
                amountMinor={Math.abs(balance.amount_minor)}
                currency={balance.currency}
                tone={balance.amount_minor > 0 ? "owed" : "owe"}
              />
            </span>
          ))}
          {line.converted ? (
            <>
              {" · "}
              <ApproxAmount converted={line.converted} />
            </>
          ) : null}
        </p>
      ))}
    </div>
  )
}

export function FriendView() {
  const { personId } = useParams<{ personId: string }>()
  const me = useMe()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const balanceQuery = useGetV1FriendsByPersonIdBalance(personId ?? "")
  const blocksQuery = useGetV1Blocks()
  const { open: openExpenseEditor } = useExpenseEditor()
  const { open: openSettleUp } = useSettleUp()
  const remindMutation = usePostV1Reminders()
  const deleteFriend = useDeleteV1FriendsByPersonId()
  const [editOpen, setEditOpen] = useState(false)
  const [removeOpen, setRemoveOpen] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [convertOpen, setConvertOpen] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [blockOpen, setBlockOpen] = useState(false)
  const unblockPerson = useUnblockPerson()

  const body = successData(balanceQuery.data?.data)

  if (!personId) {
    return (
      <div className="py-10">
        <EmptyState
          action={
            <Button render={<Link to="/app/friends" />} variant="outline">
              Back to friends
            </Button>
          }
          description="Pick a friend from your list."
          icon={UserRound}
          title="No friend selected"
        />
      </div>
    )
  }

  if (balanceQuery.isPending) {
    return (
      <div className="py-5 lg:py-8">
        <Skeleton className="h-4 w-16" />
        <div className="mt-5 flex items-center gap-4">
          <Skeleton className="size-11 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-7 w-40" />
            <Skeleton className="h-4 w-52" />
          </div>
        </div>
        <div className="mt-8 space-y-3">
          {[0, 1, 2, 3].map((row) => (
            <div className="flex items-center gap-3" key={row}>
              <Skeleton className="size-8 rounded-[9px]" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-2/5" />
                <Skeleton className="h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      </div>
    )
  }

  if (!body) {
    return (
      <div className="py-10">
        <EmptyState
          action={
            <Button render={<Link to="/app/friends" />} variant="outline">
              Back to friends
            </Button>
          }
          description="You may have removed them, or they are not in your friends list."
          icon={UserRound}
          title="Friend not found"
        />
      </div>
    )
  }

  const person = body.person
  const claims = friendBalanceClaims(body.balances)
  const lines = friendBalanceLines(body)
  const converted = toConvertedAmount(body.converted)
  const firstName = friendShortName(person)
  const mixed =
    claims.some((claim) => claim.direction === "owe") &&
    claims.some((claim) => claim.direction === "owed")
  const original = outstandingBalances(body.balances)
  const balanceGroups = mixed
    ? [
        original.filter((balance) => balance.amount_minor > 0),
        original.filter((balance) => balance.amount_minor < 0),
      ]
    : [original]
  const reminderScope = mixed ? " they owe you" : ""
  const remindParts = canRemind(person)
    ? friendRemindLabelParts(firstName, body.balances)
    : []

  const remind = async () => {
    try {
      await remindMutation.mutateAsync({ data: { person_id: person.id } })
      await queryClient.invalidateQueries()
      toast.success(`Reminder sent to ${person.name}.`)
    } catch (error) {
      toast.error(errorMessage(error))
    }
  }

  const remove = async () => {
    setRemoveError(null)
    try {
      await deleteFriend.mutateAsync({ personId: person.id })
      await queryClient.invalidateQueries()
      toast.success(`Removed ${person.name}.`)
      setRemoveOpen(false)
      void navigate("/app/friends", { replace: true })
    } catch (error) {
      setRemoveError(errorMessage(error))
    }
  }

  return (
    <div className="py-5 lg:py-8">
      <Link
        className="inline-flex items-center gap-1.5 text-muted-foreground text-sm transition-colors hover:text-foreground"
        to="/app/friends"
      >
        <ArrowLeft className="size-4" />
        Friends
      </Link>

      <header className="mt-4 flex flex-col gap-4">
        <div className="flex min-w-0 items-start gap-4">
          <PersonAvatar
            id={person.id}
            isPlaceholder={person.is_placeholder}
            name={person.name}
            size="lg"
          />
          <div className="min-w-0">
            <h1 className="truncate font-heading font-semibold text-3xl tracking-tight">
              {person.name}
            </h1>
            {person.is_deleted ? (
              <p className="text-muted-foreground text-sm">
                This person deleted their account. The shared records and the
                balance stay, and you can still record a payment to settle up.
              </p>
            ) : null}
            {balanceGroups.map((balances) => (
              <BalanceSentence
                balances={balances}
                fullName={person.name}
                key={balances[0]?.currency ?? "settled"}
                name={firstName}
                settled={claims.length === 0}
              />
            ))}
            <ApproxAmount
              className="mt-1 block"
              converted={converted}
              estimatedNet
              direction={
                converted && converted.amountMinor !== 0
                  ? converted.amountMinor > 0
                    ? "owed"
                    : "owe"
                  : null
              }
            />
            <WhyLines lines={lines} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {claims.length > 0 ? (
            <Button
              className="min-h-11"
              onClick={() => openSettleUp({ personId: person.id })}
            >
              <HandCoins />
              Settle up
            </Button>
          ) : null}
          {person.is_deleted ? null : (
            <Button
              className="min-h-11"
              onClick={() => openExpenseEditor({ personIds: [person.id] })}
              variant={claims.length > 0 ? "outline" : "default"}
            >
              <CalendarPlus />
              Add expense
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  aria-label="More actions"
                  className="min-h-11 min-w-11"
                  size="icon"
                  variant="outline"
                />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canConvertBalances(body.direct) ? (
                <DropdownMenuItem onClick={() => setConvertOpen(true)}>
                  <ArrowLeftRight />
                  Convert direct balances
                </DropdownMenuItem>
              ) : null}
              {!person.is_placeholder &&
              !person.is_deleted &&
              person.id !== me.id ? (
                <>
                  <DropdownMenuItem onClick={() => setReportOpen(true)}>
                    Report {person.name}
                  </DropdownMenuItem>
                  {(successData(blocksQuery.data?.data)?.blocked ?? []).some(
                    (entry) => entry.id === person.id
                  ) ? (
                    <DropdownMenuItem
                      onClick={() => void unblockPerson(person.id, person.name)}
                    >
                      Unblock {person.name}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onClick={() => setBlockOpen(true)}>
                      Block {person.name}
                    </DropdownMenuItem>
                  )}
                </>
              ) : null}
              {person.is_placeholder ? (
                <DropdownMenuItem onClick={() => setEditOpen(true)}>
                  <Pencil />
                  Edit details
                </DropdownMenuItem>
              ) : null}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  setRemoveError(null)
                  setRemoveOpen(true)
                }}
                variant="destructive"
              >
                <Trash2 />
                Remove friend
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {remindParts.length > 0 ? (
        <button
          aria-label={`${friendRemindLabel(firstName, body.balances)}${reminderScope}`}
          className="mt-2 inline-flex min-h-11 w-full items-center gap-2 rounded-md px-1 text-left text-primary text-sm transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          disabled={remindMutation.isPending}
          onClick={() => void remind()}
          type="button"
        >
          <BellRing className="size-4 shrink-0" />
          <span className="flex-1">
            {remindMutation.isPending
              ? "Sending..."
              : remindParts.map((part, index) =>
                  part.kind === "text" ? (
                    // biome-ignore lint/suspicious/noArrayIndexKey: label parts are in a fixed order
                    <span key={index}>{part.text}</span>
                  ) : (
                    <Money
                      // biome-ignore lint/suspicious/noArrayIndexKey: label parts are in a fixed order
                      key={index}
                      amountMinor={part.amountMinor}
                      currency={part.currency}
                    />
                  )
                )}
            {remindMutation.isPending ? null : reminderScope}
          </span>
        </button>
      ) : null}

      <div className="mt-6">
        <ExpenseList
          canAdd={!person.is_deleted && claims.length > 0}
          filters={{ person_id: person.id }}
          footer={(hasMore) =>
            hasMore ? (
              <p className="mt-4 text-center">
                <Link
                  className="font-medium text-primary text-sm underline-offset-2 hover:underline"
                  to={`/app/expenses?person=${person.id}`}
                >
                  {friendSeeAllExpensesLabel}
                </Link>
              </p>
            ) : null
          }
          showGroup
          singlePage
        />
      </div>

      {person.is_placeholder && (
        <EditPersonDialog
          onOpenChange={setEditOpen}
          open={editOpen}
          person={person}
        />
      )}

      <ConvertDialog
        balances={body.direct ?? []}
        defaultCurrency={me.defaultCurrency}
        meId={me.id}
        onClose={() => setConvertOpen(false)}
        open={convertOpen}
        scope={{ name: person.name, personId: person.id }}
      />
      {!person.is_placeholder && !person.is_deleted && person.id !== me.id ? (
        <>
          <ReportDialog
            kind="person"
            onOpenChange={setReportOpen}
            open={reportOpen}
            reportedName={person.name}
            targetId={person.id}
            title={`Report ${person.name}`}
          />
          <BlockPersonDialog
            name={person.name}
            onOpenChange={setBlockOpen}
            open={blockOpen}
            personId={person.id}
          />
        </>
      ) : null}

      <AlertDialog
        onOpenChange={(open) => {
          setRemoveOpen(open)
          if (!open) {
            setRemoveError(null)
          }
        }}
        open={removeOpen}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {person.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the friendship. Shared groups and every expense stay
              exactly where they are.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeError && (
            <p
              className="mx-6 mb-2 rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-destructive text-sm"
              role="alert"
            >
              {removeError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Keep friend</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteFriend.isPending}
              onClick={() => void remove()}
              variant="destructive"
            >
              {deleteFriend.isPending ? "Removing..." : "Remove friend"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
